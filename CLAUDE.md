# Gameboard

Scoreboard and score tracking app for an office team building event.

- Requirements: [design.md](design.md)
- Structure: [architecture.md](architecture.md)
- Build order and status: [plan.md](plan.md) (tick tasks off as they are done)

## Code rules

- Write clean, well documented, easy to read code: XML doc comments on public types and members whose purpose is not obvious from the name, short comments explaining *why* where the logic is not self-evident.
- Avoid code duplication, as long as removing it does not add too much complexity.
- Follow the recommended conventions of each language and stack (.NET / C# coding conventions, Angular style guide, TypeScript conventions).
- Game rules live in `Gameboard.Domain` and are covered by unit tests. Rejected commands throw `DomainException` with a stable code.
- Time is always passed in (`now` in the domain, `TimeProvider` in the server), never read from the system clock directly.

## Quality rules

- Workflows must be robust: every user action handles errors, retries and edge cases (offline phone, double taps, two phones, stale data), and every screen has a proper layout on its target devices (phones, 16:9 / 21:9 / 4:3 big screens, desktop).
- Testing is thorough, both automated (unit, integration, end to end) and manual (the checklist in plan.md).
- Every code path is exercised by a test: `./test.ps1` lists the lines not fully covered (a branch missed counts), add tests for them before ticking a task off. Simplify code which no valid state can reach instead of testing impossible states.

## Commands

- Build: `dotnet build`
- Test: `./test.ps1` (all tests with coverage, prints the uncovered lines per file), or `dotnet test` without coverage
