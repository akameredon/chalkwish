import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
createApp(config).listen(config.port, () => console.log(`ChalkWish on ${config.baseUrl}${config.demo ? ' (demo mode)' : ''}`));
