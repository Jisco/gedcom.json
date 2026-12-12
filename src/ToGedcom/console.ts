import { readFileSync, writeFileSync } from 'fs';
import { ConvertToGedcom } from './convert';

export function Convert(argv: any) {
  if (!argv.path) {
    console.log('Missing parameter --path (JSON file)');
    return;
  }

  try {
    const json = JSON.parse(readFileSync(argv.path as string, 'utf8'));
    const config = readFileSync((argv.opt as string) ?? 'options/version551.yaml', 'utf8');
    const start = new Date().getTime();
    const gedcom = ConvertToGedcom(json, config);

    if (argv.out) {
      writeFileSync(argv.out as string, gedcom, 'utf8');
    } else if (!argv.silent) {
      console.log(gedcom);
    }

    if (!argv.silent) {
      console.log(`Lines: ${gedcom.split('\n').length - 1}`);
      console.log(`Conversion Time: ${new Date().getTime() - start} ms`);
    }
  } catch (e) {
    console.log(e);
  }
}
