import app from './server.ts';

const port = process.env.PORT || 3001;
const host = process.env.HOST || '127.0.0.1';

app.listen(Number(port), host, () => {
  console.log(`OpenAI proxy server listening on http://${host}:${port}`);
});

export default app;
