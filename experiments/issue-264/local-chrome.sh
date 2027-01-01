#!/bin/sh
# Only for isolated local Go fixtures where unprivileged namespaces are unavailable.
exec "${CHROMIUM:?set CHROMIUM to the local test binary}" --no-sandbox --disable-dev-shm-usage "$@"
