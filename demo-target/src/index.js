import { createDemoTargetApp } from './app.js';

const port = Number(process.env.DEMO_TARGET_PORT || 4000);
const app = createDemoTargetApp();

app.listen(port, () => {
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: 'info',
      msg: 'Demo target listening',
      port,
    }),
  );
});
