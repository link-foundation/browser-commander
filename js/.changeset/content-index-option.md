---
'browser-commander': patch
---

textContent, innerText, inputValue and getAttribute now forward the index option to the locator helper, so a selector that matches multiple elements reads the requested match instead of failing Playwright strict mode or silently returning the first element (issue #221). Omitting index keeps the previous behavior, and a non-integer or negative index is rejected.
