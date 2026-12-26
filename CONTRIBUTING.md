# Contributing to ZenRBAC

Thank you for your interest in contributing to ZenRBAC.

## Local Development Workflow

1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```

2. Run the test suite:
   ```bash
   npm test
   ```

3. Run static type checking:
   ```bash
   npm run typecheck
   ```

4. Build distribution bundles:
   ```bash
   npm run build
   ```

5. Run documentation site locally:
   ```bash
   npm run docs:dev
   ```

## Pull Request Guidelines

- Ensure all existing unit tests pass before submitting.
- Add unit tests for any new features or bug fixes.
- Follow existing coding style and keep the core library free of third-party runtime dependencies.
