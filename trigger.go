package browsercommander

import (
	"context"
	"errors"
	"slices"
	"sync"
	"sync/atomic"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/inspector"
	"github.com/chromedp/cdproto/page"
)

type trigger struct {
	match   func(string) bool
	action  func(context.Context, string)
	removed atomic.Bool
}

type triggers struct {
	ctx     context.Context
	cancel  context.CancelFunc
	allowed origins
	wake    chan struct{}
	stopped chan struct{}

	// Only the ordered CDP listener touches the navigation state.
	frame               cdp.FrameID
	loader              cdp.LoaderID
	url, securityOrigin string
	loaded              bool

	mu         sync.Mutex
	registered []*trigger
	pending    string
	candidates []*trigger
	active     *trigger
	stopAction context.CancelFunc
}

func (t *triggers) init(ctx context.Context, cancel context.CancelFunc, allowed origins, frame cdp.FrameID) {
	t.ctx, t.cancel, t.allowed, t.frame = ctx, cancel, allowed, frame
	t.wake = make(chan struct{}, 1)
	t.stopped = make(chan struct{})
}

// Register adds a trigger for future loads and same-document navigations.
// The first matching registration wins. A nil match accepts all allowed URLs.
// Match should return promptly. Action must return on context cancellation.
// The idempotent unregister function also cancels this trigger's active action.
func (p *Page) Register(match func(string) bool, action func(context.Context, string)) (unregister func(), err error) {
	if action == nil {
		return nil, errors.New("browsercommander: nil action")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.ctx.Err() != nil {
		return nil, ErrClosed
	}
	tr := &trigger{match: match, action: action}
	p.registered = append(p.registered, tr)
	return sync.OnceFunc(func() {
		p.mu.Lock()
		defer p.mu.Unlock()
		// The worker may already have taken a snapshot for this load.
		tr.removed.Store(true)
		remove := func(candidate *trigger) bool { return candidate == tr }
		p.registered = slices.DeleteFunc(p.registered, remove)
		p.candidates = slices.DeleteFunc(p.candidates, remove)
		if p.active == tr {
			p.stopAction()
		}
	}), nil
}

func (t *triggers) onEvent(event any) {
	switch e := event.(type) {
	case *inspector.EventTargetCrashed:
		t.cancel()
	case *page.EventFrameStartedNavigating:
		if e.FrameID == t.frame {
			t.replace("")
			// A late load for the departing document must not restart it.
			if e.NavigationType != page.FrameStartedNavigatingNavigationTypeSameDocument &&
				e.NavigationType != page.FrameStartedNavigatingNavigationTypeHistorySameDocument {
				t.loader, t.loaded = "", false
			}
		}
	case *page.EventFrameStartedLoading:
		if e.FrameID == t.frame {
			t.replace("")
		}
	case *page.EventFrameNavigated:
		f := e.Frame
		if f.ParentID != "" {
			return
		}
		t.replace("")
		t.frame, t.loader = f.ID, f.LoaderID
		t.url, t.securityOrigin = f.URL+f.URLFragment, f.SecurityOrigin
		if f.UnreachableURL != "" {
			t.securityOrigin = ""
		}
		t.loaded = e.Type == page.NavigationTypeBackForwardCacheRestore
		if t.loaded {
			t.ready()
		}
	case *page.EventLifecycleEvent:
		if e.FrameID == t.frame && t.loader != "" && e.LoaderID == t.loader && e.Name == "load" && !t.loaded {
			t.loaded = true
			t.ready()
		}
	case *page.EventNavigatedWithinDocument:
		if e.FrameID == t.frame {
			t.url = e.URL
			if t.loaded {
				t.ready()
			}
		}
	}
}

func (t *triggers) ready() {
	if t.allowed.permits(t.url, t.securityOrigin) {
		t.replace(t.url)
	} else {
		t.replace("")
	}
}

// The CDP reader must never block on user code. Cancel immediately and keep
// only the newest ready URL while the worker finishes the previous action.
func (t *triggers) replace(raw string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.ctx.Err() != nil {
		return
	}
	if t.stopAction != nil {
		t.stopAction()
	}
	t.pending = raw
	t.candidates = nil
	if raw != "" {
		t.candidates = slices.Clone(t.registered)
		select {
		case t.wake <- struct{}{}:
		default:
		}
	}
}

func (t *triggers) run() {
	defer close(t.stopped)
	defer func() {
		t.mu.Lock()
		t.registered, t.candidates = nil, nil
		t.pending = ""
		t.mu.Unlock()
	}()
	for {
		select {
		case <-t.ctx.Done():
			return
		case <-t.wake:
			t.dispatch()
		}
	}
}

func (t *triggers) dispatch() {
	t.mu.Lock()
	raw := t.pending
	t.pending = ""
	if raw == "" || t.ctx.Err() != nil {
		t.mu.Unlock()
		return
	}
	candidates := t.candidates
	t.candidates = nil
	ctx, cancel := context.WithCancel(t.ctx)
	t.stopAction = cancel
	t.mu.Unlock()
	defer func() {
		cancel()
		t.mu.Lock()
		t.active, t.stopAction = nil, nil
		t.mu.Unlock()
	}()

	for _, tr := range candidates {
		if ctx.Err() != nil {
			return
		}
		if tr.removed.Load() || (tr.match != nil && !tr.match(raw)) {
			continue
		}
		t.mu.Lock()
		if tr.removed.Load() {
			t.mu.Unlock()
			continue
		}
		t.active = tr
		t.mu.Unlock()
		if ctx.Err() == nil {
			tr.action(ctx, raw)
		}
		return
	}
}
