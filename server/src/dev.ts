// Entry point for `npm run dev` only.
// The API must listen on the port the Vite proxy expects, even when the shell
// or a tool has set a generic PORT (for example to Vite's 5173).
process.env.PORT = process.env.DEV_API_PORT ?? '8080';

await import('./index.js');
