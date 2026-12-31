// Package browsercommander runs cancellable page triggers in isolated Chromium
// profiles. Actions receive a context usable directly with chromedp.
package browsercommander

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/page"
	"github.com/chromedp/chromedp"
)

// Options configures one browser and its private, temporary profile.
type Options struct {
	AllowedOrigins []string // Required HTTP(S) origins, without paths or wildcards.
	ExecutablePath string   // Empty uses chromedp's browser discovery.
	Visible        bool     // Show the browser window instead of running headless.
}

// Page owns one tab, browser process, profile and set of triggers.
type Page struct {
	triggers
	done     chan struct{}
	closeErr error
}

// Launch starts Chromium. Canceling parent or closing the tab also shuts down
// the page. Each launch uses a fresh allocator even for a chromedp parent.
func Launch(parent context.Context, opts Options) (*Page, error) {
	allowed, err := parseOrigins(opts.AllowedOrigins)
	if err != nil {
		return nil, err
	}
	if err := parent.Err(); err != nil {
		return nil, err
	}
	flags := slices.Clone(chromedp.DefaultExecAllocatorOptions[:])
	if opts.ExecutablePath != "" {
		flags = append(flags, chromedp.ExecPath(opts.ExecutablePath))
	}
	if opts.Visible {
		flags = append(flags, chromedp.VisibleWindow)
	}
	// The allocator creates a unique user-data-dir and removes it on exit.
	alloc, free := chromedp.NewExecAllocator(parent, flags...)
	tab, stop := chromedp.NewContext(alloc)
	tree, err := chromedp.Call(tab, page.GetFrameTree, cdp.Empty{})
	if err != nil {
		stop()
		free()
		return nil, err
	}
	ctx, cancel := context.WithCancel(tab)
	p := &Page{done: make(chan struct{})}
	p.init(ctx, cancel, allowed, tree.FrameTree.Frame.ID)
	detached, err := chromedp.Detached(tab)
	if err == nil {
		err = chromedp.Listen(ctx, p.onEvent)
	}
	if err != nil {
		cancel()
		stop()
		free()
		return nil, err
	}
	go p.run()
	go func() {
		select {
		case <-detached:
		case <-ctx.Done():
		}
		cancel()
		if tab.Err() == nil {
			grace, end := context.WithTimeout(tab, 5*time.Second)
			p.closeErr = chromedp.Cancel(grace)
			end()
		}
		stop()
		free()
		<-p.stopped
		close(p.done)
	}()
	return p, nil
}

// Navigate waits for a top-level load. It checks the requested origin before
// navigation and checks the committed URL and security origin after redirects.
// Canceling ctx stops the wait. The page continues to observe browser events.
func (p *Page) Navigate(ctx context.Context, raw string) error {
	if !p.allowed[origin(raw)] {
		return ErrOrigin
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	op, cancel := context.WithCancel(p.ctx)
	defer cancel()
	stop := context.AfterFunc(ctx, cancel)
	defer stop()
	err := chromedp.Do(op, chromedp.Navigate(raw))
	if err == nil {
		var tree page.GetFrameTreeResult
		tree, err = chromedp.Call(op, page.GetFrameTree, cdp.Empty{})
		if err == nil {
			f := tree.FrameTree.Frame
			if f.UnreachableURL != "" || !p.allowed.permits(f.URL, f.SecurityOrigin) {
				return ErrOrigin
			}
		}
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}

// Done closes after the browser, profile, listeners and worker have shut down.
func (p *Page) Done() <-chan struct{} { return p.done }

// Shutdown cancels actions and waits for cleanup. If ctx expires, cleanup
// continues and the caller can still wait on Done.
func (p *Page) Shutdown(ctx context.Context) error {
	p.cancel()
	select {
	case <-p.done:
		return p.closeErr
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Close waits for shutdown, including the current action's return. It is safe
// to call repeatedly. An action should cancel the parent and return instead.
func (p *Page) Close() error { return p.Shutdown(context.Background()) }

// ErrClosed is returned when registering on a page that is shutting down.
var ErrClosed = errors.New("browsercommander: page closed")
