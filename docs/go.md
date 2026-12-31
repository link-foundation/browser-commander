# Go page triggers

The root module is `github.com/link-foundation/browser-commander` (package
`browsercommander`). It uses chromedp to control Chromium directly. It requires
Go 1.25 or later and a local Chrome or Chromium executable. It has no Node,
Python or WebDriver dependency.

## Run the example

From a checkout with the Go module, run the [local fixture](../examples/go/main.go).

```sh
go run ./examples/go
```

The example uses browser discovery by default. Set `BROWSER_COMMANDER_CHROME`
to an executable path to select a browser. The output should show
`start /first`, `stop /first`, `start /second`, `stop /second` in that order.

## Use it in an application

Install from a repository tag containing the module with
`go get github.com/link-foundation/browser-commander@latest`. Before the first
such release, substitute the commit hash for `latest`. Import the package as
`commander` and import `github.com/chromedp/chromedp` for page operations.

```go
p, err := commander.Launch(ctx, commander.Options{
    AllowedOrigins: []string{origin},
})
if err != nil {
    return err
}
defer p.Close()

remove, err := p.Register(nil, func(action context.Context, raw string) {
    title, err := chromedp.Run(action, chromedp.Title())
    if err != nil {
        return
    }
    // Use action for all further browser operations and cancellable waits.
    watch(action, raw, title)
})
if err != nil {
    return err
}
defer remove()
if err := p.Navigate(ctx, origin+"/app"); err != nil {
    return err
}
<-p.Done()
return p.Close()
```

- **Isolation**. Each launch owns a browser and a fresh temporary user data
  directory. Use one launch per identity. Closing the page removes the
  profile, including cookies and local storage. Set `Visible: true` for a
  window or `ExecutablePath` to select an executable.
- **Origins**. Supply at least one exact HTTP(S) origin. Scheme, host and
  effective port must match. Paths, wildcards and credentials are rejected.
  `Navigate` checks the requested URL and the final document, returning
  `ErrOrigin` for a disallowed origin. Triggers also check Chromium's committed
  security origin, including for browser-initiated navigation. Redirects
  and subresources can still make network requests. The allowlist governs
  trigger dispatch and explicit navigation, not network access. Applications
  remain responsible for checking the signed-in identity and intended target.
- **Dispatch**. Register before navigating. The first matching registration
  runs on a top-level load or same-document URL change. A nil matcher accepts
  all allowed URLs. A matcher runs on the worker and must return promptly.
  Navigation, reload, unregistering the running trigger and shutdown cancel
  its action context. The worker waits for the action to return and retains
  only the latest ready page during cleanup. Calling the unregister function
  again is safe. Canceling the context passed to `Navigate` cancels the wait.
  Cancel the launch context to stop the whole session.
- **Shutdown**. Return promptly from actions when canceled. Go cannot force a
  callback to exit. `Close` waits for cleanup and is safe to repeat. Use
  `Shutdown(ctx)` to bound the caller's wait. Inside an action, cancel the
  launch context and return to avoid waiting for yourself. Closing the tab,
  losing the browser or canceling the launch context also initiates shutdown.
  Wait on `Done()` for completion.

## Verify

```sh
go test -race ./...
BROWSER_COMMANDER_CHROME="$(command -v google-chrome)" go test -race -v ./...
```

Set the variable to a valid Chromium executable for the second command.
Without it, the three browser tests skip. The remaining tests use protocol
events in memory. The browser tests use only loopback HTTP fixtures and
check cancellation before the next response, serialized cleanup, listener
release, history changes, bounded shutdown, origin checks, storage isolation and profile deletion.
