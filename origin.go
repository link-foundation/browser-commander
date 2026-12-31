package browsercommander

import (
	"errors"
	"net/url"
	"strconv"
	"strings"
)

// ErrOrigin indicates an invalid or disallowed HTTP(S) origin.
var ErrOrigin = errors.New("browsercommander: invalid or disallowed origin")

type origins map[string]bool

func parseOrigins(values []string) (origins, error) {
	allowed := make(origins)
	for _, raw := range values {
		u, err := url.Parse(raw)
		if err != nil || (u.EscapedPath() != "" && u.EscapedPath() != "/") || strings.ContainsAny(raw, "?#") {
			return nil, ErrOrigin
		}
		key := origin(raw)
		if key == "" {
			return nil, ErrOrigin
		}
		allowed[key] = true
	}
	if len(allowed) == 0 {
		return nil, ErrOrigin
	}
	return allowed, nil
}

// Compare the entire authority. Never use prefix or suffix matches for hosts.
func origin(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") ||
		u.User != nil || u.Hostname() == "" || strings.HasSuffix(u.Host, ":") ||
		strings.ContainsAny(raw, "\\\r\n\t") || strings.ContainsAny(u.Host, "%*") {
		return ""
	}
	host := strings.ToLower(u.Host)
	if port := u.Port(); port != "" {
		n, err := strconv.ParseUint(port, 10, 16)
		if err != nil || n == 0 {
			return ""
		}
		host = strings.TrimSuffix(host, ":"+port)
		if !(u.Scheme == "http" && n == 80 || u.Scheme == "https" && n == 443) {
			host += ":" + strconv.Itoa(int(n))
		}
	}
	return u.Scheme + "://" + host
}

func (allowed origins) permits(raw, securityOrigin string) bool {
	key := origin(raw)
	return allowed[key] && key == origin(securityOrigin)
}
