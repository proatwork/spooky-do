// Workers' `nodejs_compat` provides AsyncLocalStorage. Declared here so the client declaration
// build doesn't need all of @types/node.
declare module "node:async_hooks" {
  export class AsyncLocalStorage<T> {
    run<R>(store: T, callback: () => R): R;
    getStore(): T | undefined;
  }
}
