import page from "./index.html";

const port = Number(process.env.BROWSER_PORT ?? 3070);

const server = Bun.serve({
  port,
  development: { hmr: false, console: true },
  routes: { "/*": page },
});

console.log(`harness at ${server.url}`);
