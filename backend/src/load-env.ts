// Must be the first import of the worker entry point. Processor decorators read
// process.env at import time, so the .env files have to be loaded before the
// rest of the module graph is evaluated.
import { config } from 'dotenv';

config({ path: '../.env' });
config();
