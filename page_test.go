package browsercommander

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/chromedp/cdproto/browser"
	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/page"
	"github.com/chromedp/chromedp"
)

func receive[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	select {
	case value := <-ch:
		return value
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for lifecycle event")
		var zero T
		return zero
	}
}

func launchFixture(t *testing.T, ctx context.Context, allowed string) *Page {
	t.Helper()
	path := os.Getenv("BROWSER_COMMANDER_CHROME")
	if path == "" {
		t.Skip("set BROWSER_COMMANDER_CHROME to run the Chromium fixture")
	}
	p, err := Launch(ctx, Options{ExecutablePath: path, AllowedOrigins: []string{allowed}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		wait, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := p.Shutdown(wait); err != nil {
			t.Error(err)
		}
	})
	return p
}

func profile(t *testing.T, p *Page) string {
	t.Helper()
	cmd, err := chromedp.CallBrowser(p.ctx, browser.GetBrowserCommandLine, cdp.Empty{})
	if err != nil {
		t.Fatal(err)
	}
	for _, arg := range cmd.Arguments {
		if dir, ok := strings.CutPrefix(arg, "--user-data-dir="); ok && dir != "" {
			if _, err := os.Stat(dir); err != nil {
				t.Fatal(err)
			}
			return dir
		}
	}
	t.Fatal("missing private profile")
	return ""
}

func checkClosed(t *testing.T, p *Page, dir string) {
	t.Helper()
	receive(t, p.Done())
	if err := p.Close(); err != nil {
		t.Error(err)
	}
	if p.ctx.Err() == nil || len(p.registered) != 0 || p.active != nil || p.stopAction != nil {
		t.Error("listener context, registrations or action survived close")
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("profile still present: %v", err)
	}
	if _, err := p.Register(nil, func(context.Context, string) {}); !errors.Is(err, ErrClosed) {
		t.Errorf("register after close: %v", err)
	}
}

func TestNavigationAndPageClose(t *testing.T) {
	respond := make(chan struct{})
	requested := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/second" {
			close(requested)
			select {
			case <-respond:
			case <-r.Context().Done():
				return
			}
		}
		fmt.Fprintf(w, "<title>%s</title>", r.URL.Path)
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	p := launchFixture(t, ctx, server.URL)
	dir := profile(t, p)
	started := make(chan string, 2)
	cancelled := make(chan struct{})
	cleaned := make(chan struct{})
	finish := make(chan struct{})
	exited := make(chan struct{})
	unregister, err := p.Register(nil, func(action context.Context, raw string) {
		title, err := chromedp.Run(action, chromedp.Title())
		if err != nil || raw != server.URL+title {
			t.Errorf("action on %q: title %q, error %v", raw, title, err)
		}
		started <- title
		<-action.Done()
		if title == "/first" {
			close(cancelled)
			select {
			case <-finish:
			case <-ctx.Done():
			}
			close(cleaned)
		} else {
			close(exited)
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := p.Navigate(ctx, server.URL+"/first"); err != nil {
		t.Fatal(err)
	}
	if got := receive(t, started); got != "/first" {
		t.Fatal(got)
	}

	// Browser-initiated navigation must cancel even before the new response.
	if _, err := chromedp.Run(p.ctx, chromedp.Evaluate[string]("location.href = '/second'")); err != nil {
		t.Fatal(err)
	}
	receive(t, requested)
	receive(t, cancelled)
	loaded := make(chan struct{}, 1)
	if err := chromedp.Listen(p.ctx, func(event any) {
		if _, ok := event.(*page.EventLoadEventFired); ok {
			loaded <- struct{}{}
		}
	}); err != nil {
		t.Fatal(err)
	}
	close(respond)
	receive(t, loaded)
	select {
	case got := <-started:
		t.Fatalf("%s overlapped first action cleanup", got)
	default:
	}
	close(finish)
	if got := receive(t, started); got != "/second" {
		t.Fatal(got)
	}
	receive(t, cleaned)

	// Close the actual tab, without calling Page.Close to initiate cleanup.
	_, _ = chromedp.Call(p.ctx, page.Close, cdp.Empty{})
	checkClosed(t, p, dir)
	receive(t, exited)
	unregister()
	unregister()
}

func TestIsolatedProfilesAndOrigins(t *testing.T) {
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "<title>outside</title>")
	}))
	defer other.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/redirect" {
			http.Redirect(w, r, other.URL, http.StatusFound)
			return
		}
		fmt.Fprint(w, "<title>inside</title>")
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	a := launchFixture(t, ctx, server.URL)
	b := launchFixture(t, ctx, server.URL)
	dirA, dirB := profile(t, a), profile(t, b)
	if dirA == dirB {
		t.Fatal("profiles shared")
	}
	if err := a.Navigate(ctx, server.URL); err != nil {
		t.Fatal(err)
	}
	if _, err := chromedp.Run(a.ctx, chromedp.Evaluate[string]("localStorage.owner = 'a'")); err != nil {
		t.Fatal(err)
	}
	if err := b.Navigate(ctx, server.URL); err != nil {
		t.Fatal(err)
	}
	if got, err := chromedp.Run(b.ctx, chromedp.Evaluate[string]("localStorage.owner || 'empty'")); err != nil || got != "empty" {
		t.Fatalf("cross-profile storage: %q, %v", got, err)
	}
	seen := make(chan string, 2)
	_, err := b.Register(nil, func(ctx context.Context, raw string) { seen <- raw })
	if err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{other.URL, server.URL + "/redirect"} {
		if err := b.Navigate(ctx, raw); !errors.Is(err, ErrOrigin) {
			t.Fatalf("expected origin rejection for %s, got %v", raw, err)
		}
	}
	if err := b.Navigate(ctx, server.URL+"/allowed"); err != nil {
		t.Fatal(err)
	}
	if got := receive(t, seen); got != server.URL+"/allowed" {
		t.Fatalf("disallowed URL triggered: %s", got)
	}
	if err := a.Close(); err != nil {
		t.Fatal(err)
	}
	checkClosed(t, a, dirA)
	if _, err := os.Stat(dirB); err != nil {
		t.Fatal(err)
	}
	cancel()
	checkClosed(t, b, dirB)
}

func TestHistoryAndBoundedShutdown(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "<title>history</title>")
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	p := launchFixture(t, ctx, server.URL)
	dir := profile(t, p)
	started := make(chan string, 2)
	cancelled := make(chan string, 2)
	finish := make(chan struct{})
	_, err := p.Register(nil, func(action context.Context, raw string) {
		started <- raw
		<-action.Done()
		cancelled <- raw
		if strings.HasSuffix(raw, "/next") {
			select {
			case <-finish:
			case <-ctx.Done():
			}
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := p.Navigate(ctx, server.URL+"/start"); err != nil {
		t.Fatal(err)
	}
	if receive(t, started) != server.URL+"/start" {
		t.Fatal("unexpected initial URL")
	}
	if _, err := chromedp.Run(p.ctx, chromedp.Evaluate[bool]("history.pushState({}, '', '/next'); true")); err != nil {
		t.Fatal(err)
	}
	if receive(t, cancelled) != server.URL+"/start" || receive(t, started) != server.URL+"/next" {
		t.Fatal("unexpected history transition")
	}
	wait, stop := context.WithCancel(ctx)
	stop()
	if err := p.Shutdown(wait); !errors.Is(err, context.Canceled) {
		t.Fatalf("shutdown ignored wait context: %v", err)
	}
	if receive(t, cancelled) != server.URL+"/next" {
		t.Fatal("shutdown did not cancel the current action")
	}
	select {
	case <-p.Done():
		t.Fatal("shutdown completed during action cleanup")
	default:
	}
	close(finish)
	checkClosed(t, p, dir)
}
