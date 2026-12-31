package browsercommander

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/page"
)

const site = "https://fixture.test"

func TestOrigins(t *testing.T) {
	for _, raw := range []string{"", "file:///tmp", "https://*.test", site + "/path", site + "?", site + "#", site + ":65536", "https://user@fixture.test"} {
		if _, err := parseOrigins([]string{raw}); !errors.Is(err, ErrOrigin) {
			t.Errorf("accepted invalid origin %q", raw)
		}
	}
	if _, err := parseOrigins(nil); !errors.Is(err, ErrOrigin) {
		t.Fatal("missing allowlist")
	}
	allowed, err := parseOrigins([]string{"https://FIXTURE.TEST:443/", "http://[::1]:8080"})
	if err != nil || !allowed.permits(site+"/a?q=1#fragment", site) ||
		!allowed.permits("http://[::1]:8080/", "http://[::1]:8080") {
		t.Fatalf("valid origins: %v, %v", allowed, err)
	}
	for _, raw := range []string{site + ".evil", site + ":444", "http://fixture.test", site + "@evil.test", "https://evil.test@fixture.test", site + "\\@evil.test", "data:text/plain,x", "null"} {
		if allowed.permits(raw, site) || allowed.permits(site, raw) {
			t.Errorf("trusted %q", raw)
		}
	}
}

func testPage(t *testing.T) *Page {
	p := &Page{}
	ctx, cancel := context.WithCancel(t.Context())
	p.init(ctx, cancel, origins{site: true}, "main")
	go p.run()
	t.Cleanup(func() {
		cancel()
		receive(t, p.stopped)
	})
	return p
}

func load(p *Page, loader cdp.LoaderID, path string) {
	p.onEvent(&page.EventFrameNavigated{Frame: &cdp.Frame{
		ID: "main", LoaderID: loader, URL: site + path, SecurityOrigin: site,
	}})
	p.onEvent(&page.EventLifecycleEvent{FrameID: "main", LoaderID: loader, Name: "load"})
}

func TestReloadHistoryAndUnregister(t *testing.T) {
	p := testPage(t)
	starts := make(chan context.Context, 3)
	remove, err := p.Register(func(raw string) bool { return strings.HasPrefix(raw, site+"/app") },
		func(ctx context.Context, raw string) {
			starts <- ctx
			<-ctx.Done()
		})
	if err != nil {
		t.Fatal(err)
	}
	fallback := make(chan string, 1)
	if _, err := p.Register(nil, func(_ context.Context, raw string) { fallback <- raw }); err != nil {
		t.Fatal(err)
	}
	load(p, "one", "/app")
	first := receive(t, starts)
	p.onEvent(&page.EventFrameStartedLoading{FrameID: "iframe"})
	p.onEvent(&page.EventLifecycleEvent{FrameID: "main", LoaderID: "one", Name: "load"})
	if first.Err() != nil {
		t.Fatal("iframe or duplicate event stopped action")
	}
	p.onEvent(&page.EventFrameStartedNavigating{FrameID: "main", NavigationType: page.FrameStartedNavigatingNavigationTypeReload})
	receive(t, first.Done())
	load(p, "two", "/app")
	second := receive(t, starts)
	p.onEvent(&page.EventNavigatedWithinDocument{FrameID: "main", URL: site + "/app#next"})
	receive(t, second.Done())
	third := receive(t, starts)
	remove()
	remove()
	receive(t, third.Done())
	load(p, "three", "/app")
	if got := receive(t, fallback); got != site+"/app" {
		t.Fatal(got)
	}
}

func TestSupersededLoadsDuringCleanup(t *testing.T) {
	p := testPage(t)
	started := make(chan string, 4)
	resume := make(chan struct{})
	_, err := p.Register(nil, func(ctx context.Context, raw string) {
		started <- raw
		if raw == site+"/first" {
			<-ctx.Done()
			select {
			case <-resume:
			case <-p.ctx.Done():
			}
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	load(p, "one", "/first")
	receive(t, started)
	load(p, "two", "/stale")
	load(p, "three", "/latest")
	p.onEvent(&page.EventLifecycleEvent{FrameID: "main", LoaderID: "two", Name: "load"})
	close(resume)
	if got := receive(t, started); got != site+"/latest" {
		t.Fatalf("dispatched superseded load %q", got)
	}
}

func TestLateLoadAfterNavigationStart(t *testing.T) {
	p := testPage(t)
	p.onEvent(&page.EventFrameNavigated{Frame: &cdp.Frame{
		ID: "main", LoaderID: "old", URL: site + "/old", SecurityOrigin: site,
	}})
	p.onEvent(&page.EventFrameStartedNavigating{FrameID: "main", NavigationType: page.FrameStartedNavigatingNavigationTypeDifferentDocument})
	p.onEvent(&page.EventLifecycleEvent{FrameID: "main", LoaderID: "old", Name: "load"})
	if p.loaded {
		t.Fatal("accepted load for the departing document")
	}
}

func TestUnregisterDuringMatch(t *testing.T) {
	p := testPage(t)
	matching, resume := make(chan struct{}), make(chan struct{})
	got := make(chan string, 1)
	remove, err := p.Register(func(string) bool {
		close(matching)
		select {
		case <-resume:
		case <-p.ctx.Done():
		}
		return true
	}, func(context.Context, string) { got <- "removed" })
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Register(nil, func(context.Context, string) { got <- "fallback" }); err != nil {
		t.Fatal(err)
	}
	load(p, "one", "/app")
	receive(t, matching)
	remove()
	close(resume)
	if name := receive(t, got); name != "fallback" {
		t.Fatal(name)
	}
}

func TestRemovedMatcherIsSkipped(t *testing.T) {
	p := testPage(t)
	var remove func()
	_, err := p.Register(func(string) bool {
		remove()
		return false
	}, func(context.Context, string) { t.Error("unexpected first match") })
	if err != nil {
		t.Fatal(err)
	}
	remove, err = p.Register(func(string) bool {
		t.Error("called a matcher after unregister returned")
		return true
	}, func(context.Context, string) { t.Error("unexpected removed action") })
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	if _, err := p.Register(nil, func(context.Context, string) { close(done) }); err != nil {
		t.Fatal(err)
	}
	load(p, "one", "/app")
	receive(t, done)
}
