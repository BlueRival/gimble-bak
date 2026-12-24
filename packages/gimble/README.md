# gimble

**gimble reads and writes your customers' CRM data through one set of types, so the same code works whichever CRM each
customer uses.**

This package is the short name of [`@gimble/server`](https://www.npmjs.com/package/@gimble/server). It holds no code of its
own: it passes on everything that `@gimble/server` exports, at the same version. The connectors and the documentation use
`@gimble/server`, so install that one:

```sh
npm install @gimble/server
```

An application that already imports `gimble`, `gimble/connector` or `gimble/testkit` keeps working. Both names give the
same functions.

[Documentation and examples](https://bluerival.com/oss/gimble) |
[Change log](https://github.com/BlueRival/gimble/blob/main/CHANGELOG.md)

## License

[MIT](https://github.com/BlueRival/gimble/blob/main/LICENSE)
