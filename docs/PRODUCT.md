# Product

What filter-grid is for, and what it leaves out. How it looks and behaves is in [DESIGN.md](DESIGN.md); how it is built is in [ARCHITECTURE.md](ARCHITECTURE.md). The feature list is in the [README](../README.md#features).

## Who it is for

- **The application developer** installs the packages, writes a def and places the components. They keep their own backend, router and design tokens.
- **The person using the grid** filters, reads and edits rows. They may be on a phone, on a keyboard alone, or reading right to left.
- **The agent** writes defs and wires a grid into an application, so what it writes is plain data that is checked, with a code for each mistake.

## Principles

1. **Composition from the ground up.** Instead of a data grid library beside a list library, the table, list, cards and board are compositions of the same parts, and filtering, search, sorting, grouping, selection and the row panel compose into each of them. UI SDK makes this possible: every view type is composed from its behaviours (virtualisation, focus, selection, drag), not built as a monolith.
2. **Agent-friendly by design.** Field, filter and sort defs are plain data an agent can generate; a refusal from the application is a code with params, shown to the user as a message.

## Quality bar

Kikstart's grid UI is the bar this UI is measured against.

## Non-goals

Do not add these without asking. Each links to the rule that explains it.

- **A backend.** No connection, write, auth or route in a package: [Rules](ARCHITECTURE.md#rules).
- **Access control.** The library narrows what a user sees, never what they may see: [SECURITY.md](SECURITY.md).
- **A framework binding to a router.** The grid works from the address bar, and the application passes its own link: [Provider](ARCHITECTURE.md#provider).
- **A formula language.** Calculated fields stop at arithmetic on one row: [Define](ARCHITECTURE.md#define).
- **Counts on presets or on a filter's options, and estimated counts:** [Store](ARCHITECTURE.md#store), [Data source](ARCHITECTURE.md#data-source).
- **A theme.** The look comes from the application's UI SDK tokens: [Theming](DESIGN.md#cross-cutting).
