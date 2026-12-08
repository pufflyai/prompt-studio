# Rendered chat rows need unique keys

## 1. When to use

- Changing how a chat transcript folds tool activity, groups replies, or assigns keys for scrolling.

## 2. Failure

- Saved history can contain the same provider message ID more than once. Two rendered occurrences with the same key share a measurement cache entry. React can also leave extra rows mounted after scrolling. As a result, messages draw on top of one another.

## 3. Prevention

- Give every rendered row a stable key, including repeated messages and continued replies. Keep provider IDs for actions and read tracking.
- Exercise the saved transcript in a browser. Check mounted row order and geometry at the latest reply, scroll away, and return.

## 4. Evidence

- [Chat row identity tests](../../packages/ui/src/components/chat-ui/components/chat-message-rows.p0.test.ts)
- [Browser transcript regression](../../packages/canvas-tests/src/ui/ui/chat-long-activity.p1.spec.ts)
