#!/usr/bin/env node
import yargs from 'yargs';
import { Convert as ConvertToJSON } from './ToJSON/console';
import { Convert as ConvertToGedcom } from './ToGedcom/console';

const { hideBin } = require('yargs/helpers');
let argv = yargs(hideBin(process.argv)).parseSync();

if (!argv.mode || argv.mode === 'JSON') {
  ConvertToJSON(argv);
} else {
  ConvertToGedcom(argv);
}
