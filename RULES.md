# Rules

Code style rules for this repository. They apply to all code: source, tests, demos, and
examples in the documentation.

## No one-line, unblocked conditionals

Put the body of every `if`, `else if`, and `else` in a block.

```js
// Wrong
if (done) return output;

// Right
if (done) {
  return output;
}
```
