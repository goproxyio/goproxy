---
name: configure-goproxy
description: Configure, verify or troubleshoot goproxy.io for public Go module downloads, including private repository exclusions and restoring earlier settings.
---

# Configure the Go module proxy

Use the user's chosen endpoint. The public service accepts https://goproxy.io,
https://www.goproxy.io and https://proxy.golang.com.cn. Keep the same host
throughout the instructions. Examples below use the primary domain.

## Check the scope

Read `go env GOPROXY GOPRIVATE GONOPROXY GONOSUMDB GOSUMDB` locally.
Keep private paths and credentials out of reports. Preserve existing corporate
proxy rules and checksum settings. For private modules, check that their prefixes
are excluded before initiating a download. GOPRIVATE supplies defaults for
GONOPROXY and GONOSUMDB when those settings have no separate values.

## Test and apply

For a one-command test on a POSIX shell, run
`GOPROXY=https://goproxy.io,direct go list -m golang.org/x/text@latest`.
Use a public module for this test. Go falls back to the repository on HTTP
404 or 410 with this separator. A timeout or 5xx response stops the request.

When the user wants a persistent change, record the previous setting and use
`go env -w GOPROXY=https://goproxy.io,direct`. Check `go env GOPROXY`.
If the effective value differs, look for shell or IDE overrides.

## Diagnose and restore

Check the selected host's `/github.com` for connectivity, then
`/golang.org/x/text/@latest` for a JSON version and
`/sumdb/sum.golang.org/latest` for the checksum tree. Report each failure
separately. Keep checksum verification enabled.

Restore an existing saved proxy with its original value. If the user previously
had no saved override, `go env -u GOPROXY` removes the new one. Session-only
changes can be cleared by closing the session.
