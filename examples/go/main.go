// Run with go run ./examples/go. Only the local fixture is used.
package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"time"

	"github.com/chromedp/chromedp"
	commander "github.com/link-foundation/browser-commander"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "<title>%s</title>", r.URL.Path)
	}))
	defer server.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	p, err := commander.Launch(ctx, commander.Options{
		AllowedOrigins: []string{server.URL},
		ExecutablePath: os.Getenv("BROWSER_COMMANDER_CHROME"),
	})
	if err != nil {
		return err
	}
	defer p.Close()

	started := make(chan error)
	remove, err := p.Register(nil, func(action context.Context, raw string) {
		title, err := chromedp.Run(action, chromedp.Title())
		fmt.Println("start", title)
		select {
		case started <- err:
		case <-action.Done():
			return
		}
		<-action.Done()
		fmt.Println("stop", title)
	})
	if err != nil {
		return err
	}
	defer remove()

	for _, path := range []string{"/first", "/second"} {
		if err := p.Navigate(ctx, server.URL+path); err != nil {
			return err
		}
		select {
		case err := <-started:
			if err != nil {
				return err
			}
		case <-p.Done():
			return commander.ErrClosed
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	remove()
	return p.Close()
}
