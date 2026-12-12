import isArray from 'lodash/isArray';
import isPlainObject from 'lodash/isPlainObject';
import isString from 'lodash/isString';
import yaml from 'js-yaml';

const MAX_LINE_LENGTH = 200;
const POINTER = /^@[^@]+@$/;
const TIME_AT_END = /^(.*\S)\s+(\d{1,2}:\d{2}(?::\d{2})?)$/;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Properties which are created by the date conversion, all other properties of a date object are sub tags */
const DATE_PROPERTIES = [
  'Original',
  'Value',
  'About',
  'Calculated',
  'Estimated',
  'Before',
  'After',
  'Between',
  'And',
  'Interpreted',
  'From',
  'To',
  'HasMonth',
  'HasYear',
  'HasDay',
  'Calendar',
];

/** Tags which collect lines of CONC and CONT without own value in the property Text */
const TEXT_TAGS = ['NOTE', 'ADDR'];

/** Tags which are only used to merge values while parsing, they are created from line breaks */
const MERGE_TAGS = ['CONC', 'CONT'];

/** The parser creates an empty object (or an object with only a value) for a known tag without value, e.g. "2 TYPE" */
const EMPTY_TAG = 'TYPE';

interface Definition {
  Tag: string;
  Property?: string;
  CollectAs?: string;
  MergeWithLast?: boolean | string;
  Replace?: { Value: string; With: string };
}

/**
 * Converts a JSON object, which was created by the GEDCOM to JSON parser, back to GEDCOM text
 *
 * @param json - The parsing result object
 * @param config - The yaml definition, that was used to create the json
 */
export function ConvertToGedcom(json: any, config: string): string {
  return new GedcomWriter(config, json).Write();
}

class GedcomWriter {
  constructor(config: string, private json: any) {
    const definitions: Definition[] = ((yaml.load(config) as any)?.Definition ?? []) as Definition[];

    for (const definition of definitions) {
      if (definition.MergeWithLast || MERGE_TAGS.includes(definition.Tag)) {
        continue;
      }

      const key = definition.CollectAs ?? definition.Property;
      if (key && !this.definitionByKey.has(key)) {
        this.definitionByKey.set(key, definition);
        this.keyRank.set(key, this.keyRank.size);
      }
    }
  }

  private definitionByKey = new Map<string, Definition>();
  private keyRank = new Map<string, number>();
  private lines: string[] = [];
  private familiesById?: Map<any, any>;

  // canonical order, so the output does not depend on the key order of the json
  private SortedKeys(obj: any): string[] {
    const rank = (key: string) => this.keyRank.get(key) ?? Number.MAX_SAFE_INTEGER;
    return Object.keys(obj)
      .map((key, index) => ({ key, index }))
      .sort((a, b) => rank(a.key) - rank(b.key) || a.index - b.index)
      .map((x) => x.key);
  }

  Write(): string {
    this.lines = [];

    const keys = Object.keys(this.json ?? {});
    const ordered = keys.includes('Head') ? ['Head', ...keys.filter((k) => k !== 'Head')] : keys;

    for (const key of ordered) {
      const definition = this.definitionByKey.get(key);
      if (!definition) {
        continue;
      }

      for (const record of this.toArray(this.json[key])) {
        this.WriteRecord(definition, record, key);
      }
    }

    this.lines.push('0 TRLR');
    return this.lines.join('\n') + '\n';
  }

  private WriteRecord(definition: Definition, record: any, key: string) {
    const rest = isPlainObject(record) ? { ...record } : { [definition.Property ?? 'Id']: record };
    const id = this.TakeOwnValue(rest, definition.Property ?? 'Id') ?? this.TakeOwnValue(rest, 'Value');
    const text = definition.Tag === 'NOTE' ? this.TakeText(rest) : undefined;

    const tag = id !== undefined && POINTER.test(id) ? `@${id.slice(1, -1)}@ ${definition.Tag}` : definition.Tag;
    this.WriteValueLines(0, tag, text, true);
    this.WriteChildren(1, rest, key, id);
  }

  /**
   * Writes all properties of an object as sub tags
   */
  private WriteChildren(level: number, obj: any, parentKey: string, recordId?: string) {
    let namesWritten = false;

    for (const key of this.SortedKeys(obj)) {
      const value = obj[key];

      if (parentKey === 'Individuals' && key === 'Relations') {
        this.WriteRelations(level, value, recordId);
      } else if (parentKey === 'Individuals' && ['Fullname', 'Givenname', 'Surname'].includes(key)) {
        if (!namesWritten) {
          this.WriteNames(level, obj);
          namesWritten = true;
        }
      } else {
        this.WriteProperty(level, key, value);
      }
    }
  }

  private WriteProperty(level: number, key: string, value: any) {
    const definition = this.definitionByKey.get(key);
    if (!definition) {
      return;
    }

    for (const item of this.toArray(value)) {
      if (isPlainObject(item)) {
        for (const part of this.SplitParallelArrays(item, definition)) {
          this.WriteObject(level, definition, part);
        }
      } else {
        this.WriteValueLines(level, definition.Tag, this.ToValue(definition, item));
      }
    }
  }

  private WriteObject(level: number, definition: Definition, obj: any) {
    const rest = { ...obj };

    if (definition.Tag === 'DATE') {
      this.WriteDate(level, rest);
      return;
    }

    let own: string | undefined;
    let text: string | undefined;
    if (TEXT_TAGS.includes(definition.Tag)) {
      text = this.TakeText(rest);
      own = this.TakeOwnValue(rest, definition.Property ?? 'Id');
    } else if (definition.Property) {
      own = this.TakeOwnValue(rest, definition.Property);
    }

    // an object without further properties can only be created by an empty sub tag
    const emptyChild = own === undefined && text === undefined && ('Value' in rest || Object.keys(rest).length === 0);
    own ??= this.TakeOwnValue(rest, 'Value');
    const onlyEmptyChild = emptyChild && Object.keys(rest).length === 0;

    if (text !== undefined) {
      this.WriteValueLines(level, definition.Tag, text, true);
    } else {
      this.WriteValueLines(level, definition.Tag, own === undefined ? undefined : this.ToValue(definition, own));
    }

    for (const key of this.SortedKeys(rest)) {
      if (definition.Tag === 'SLGC' && key === 'Relations') {
        // FAMC under SLGC shares the property with FAM
        for (const item of this.toArray(rest[key])) {
          this.WriteValueLines(level + 1, 'FAMC', isPlainObject(item) ? item.Id : item);
        }
        continue;
      }

      this.WriteProperty(level + 1, key, rest[key]);
    }

    if (onlyEmptyChild) {
      this.WriteValueLines(level + 1, EMPTY_TAG);
    }
  }

  private WriteDate(level: number, date: any) {
    const original = date.Original ?? this.DateFromValue(date);
    if (original === undefined) {
      return;
    }

    // the time of a date is merged into the original text
    const match = TIME_AT_END.exec(original);
    if (match) {
      this.lines.push(`${level} DATE ${match[1]}`);
      this.lines.push(`${level + 1} TIME ${match[2]}`);
    } else {
      this.lines.push(`${level} DATE ${original}`);
    }

    // sub tags of the date, like SOUR or NOTE
    for (const key of Object.keys(date).filter((k) => !DATE_PROPERTIES.includes(k))) {
      this.WriteProperty(level + 1, key, date[key]);
    }
  }

  private DateFromValue(date: any): string | undefined {
    const parsed = date.Value ? new Date(date.Value) : undefined;
    if (!parsed || isNaN(parsed.getTime())) {
      return undefined;
    }

    const parts: string[] = [];
    if (date.HasDay) {
      parts.push(String(parsed.getDate()));
    }
    if (date.HasMonth) {
      parts.push(MONTHS[parsed.getMonth()]);
    }
    if (date.HasYear) {
      parts.push(String(parsed.getFullYear()));
    }

    return parts.join(' ');
  }

  /**
   * GIVN and SURN are merged into the individual, so they are written below the NAME tag again
   */
  private WriteNames(level: number, individual: any) {
    const names = individual.Fullname === undefined ? [undefined] : this.toArray(individual.Fullname);
    const nameTexts = names.map((n) => (isPlainObject(n) ? n.Value : n));

    const givenNames = this.AssignNameParts(this.toArray(individual.Givenname), nameTexts, (text, value) => text.split('/')[0].trim() === value);
    const surnames = this.AssignNameParts(this.toArray(individual.Surname), nameTexts, (text, value) => text.split('/')[1] === value);

    names.forEach((name, index) => {
      const rest = isPlainObject(name) ? { ...name } : {};
      const own = isPlainObject(name) ? this.TakeOwnValue(rest, 'Value') : name;
      const onlyValue = isPlainObject(name) && Object.keys(rest).length === 0;
      this.WriteValueLines(level, 'NAME', own === undefined ? undefined : String(own));

      this.WriteNamePart(level + 1, 'GIVN', givenNames[index], rest.Givenname);
      this.WriteNamePart(level + 1, 'SURN', surnames[index], rest.Surname);
      delete rest.Givenname;
      delete rest.Surname;

      for (const key of Object.keys(rest)) {
        this.WriteProperty(level + 1, key, rest[key]);
      }

      if (onlyValue) {
        this.WriteValueLines(level + 1, EMPTY_TAG);
      }
    });
  }

  private WriteNamePart(level: number, tag: string, values: any[], children: any) {
    values.forEach((value, index) => {
      if (index === 0 && isPlainObject(children)) {
        this.WriteObject(level, { Tag: tag }, { Value: value, ...children });
      } else {
        this.WriteValueLines(level, tag, String(value));
      }
    });

    if (values.length === 0 && isPlainObject(children)) {
      this.WriteObject(level, { Tag: tag }, children);
    }
  }

  /**
   * The parser merges the GIVN and SURN values of all names into the individual, so the names are searched by their text.
   * Values without a matching name are distributed in reverse order, because the parser collects them reversed.
   */
  private AssignNameParts(values: any[], nameTexts: any[], matches: (nameText: string, value: string) => boolean): any[][] {
    const assigned: any[][] = nameTexts.map(() => []);
    const remaining = [...values];

    nameTexts.forEach((text, index) => {
      const found = isString(text) ? remaining.findIndex((v) => matches(text, String(v))) : -1;
      if (found >= 0) {
        assigned[index].push(remaining.splice(found, 1)[0]);
      }
    });

    remaining.reverse();
    const open = assigned.map((a, i) => i).filter((i) => assigned[i].length === 0);
    remaining.forEach((value, index) => {
      assigned[open[index] ?? assigned.length - 1].push(value);
    });

    return assigned;
  }

  /**
   * FAMC and FAMS share the same property, so the family decides which tag is needed
   */
  private WriteRelations(level: number, relations: any, individualId?: string) {
    this.familiesById ??= new Map([...this.toArray(this.json.Relations)].reverse().map((f: any) => [f.Id, f]));

    for (const relation of this.toArray(relations)) {
      const id = isPlainObject(relation) ? relation.Value : relation;
      const family = this.familiesById.get(id);
      const isChild = family && this.toArray(family.Children).includes(individualId);
      const definition: Definition = { Tag: isChild ? 'FAMC' : 'FAMS' };

      if (isPlainObject(relation)) {
        this.WriteObject(level, definition, relation);
      } else {
        this.lines.push(`${level} ${definition.Tag} ${relation}`);
      }
    }
  }

  /**
   * Repeated tags are collected in a single object with arrays (for example 2 BIRT tags with DATE and PLAC each),
   * so the object is split again. Properties, which are no arrays, can only belong to the first tag.
   */
  private SplitParallelArrays(obj: any, definition: Definition): any[] {
    const arrays = Object.keys(obj).filter((k) => k !== definition.Property && isArray(obj[k]));

    if (arrays.length < 2) {
      return [obj];
    }

    const count = Math.max(...arrays.map((k) => obj[k].length));

    return Array.from({ length: count }, (_, index) => {
      const part: any = {};

      for (const key of Object.keys(obj)) {
        if (arrays.includes(key)) {
          if (index < obj[key].length) {
            part[key] = obj[key][index];
          }
        } else if (index === 0) {
          part[key] = obj[key];
        }
      }

      return part;
    });
  }

  private TakeOwnValue(obj: any, property: string): string | undefined {
    if (!(property in obj)) {
      return undefined;
    }

    let value = obj[property];
    delete obj[property];

    // the own value and the value of a sub tag with the same property are collected in one array
    if (isArray(value)) {
      const [first, ...others] = value;
      if (others.length > 0) {
        obj[property] = others;
      }
      value = first;
    }

    return value == null ? undefined : String(value);
  }

  private TakeText(obj: any): string | undefined {
    const text = obj.Text;
    delete obj.Text;
    return isString(text) ? text : undefined;
  }

  private ToValue(definition: Definition, value: any): string {
    const text = String(value);

    if (definition.Replace?.With && text.includes(definition.Replace.With)) {
      return text.split(definition.Replace.With).join(definition.Replace.Value);
    }

    return text;
  }

  /**
   * Adds the line and splits the value into CONT and CONC lines if needed
   *
   * @param tag - The tag, optionally with leading xref id
   * @param asText - Writes the whole value as CONC and CONT lines, like the parser reads texts of notes
   */
  private WriteValueLines(level: number, tag: string, value?: string, asText = false) {
    const prefix = `${level} ${tag}`;
    if (value === undefined) {
      this.lines.push(prefix);
      return;
    }

    const contLevel = level + 1;
    if (asText) {
      this.lines.push(prefix);
    }

    value.split('\n').forEach((part, index) => {
      this.SplitLongLine(part).forEach((chunk, chunkIndex) => {
        const text = chunk === '' ? '' : ` ${chunk}`;

        if (asText && index === 0 && chunkIndex === 0) {
          if (chunk !== '') {
            this.lines.push(`${contLevel} CONC${text}`);
          }
        } else if (index === 0 && chunkIndex === 0) {
          this.lines.push(`${prefix}${text}`);
        } else if (chunkIndex === 0) {
          this.lines.push(`${contLevel} CONT${text}`);
        } else {
          this.lines.push(`${contLevel} CONC${text}`);
        }
      });
    });
  }

  private SplitLongLine(text: string): string[] {
    const chunks: string[] = [];

    while (text.length > MAX_LINE_LENGTH) {
      let end = MAX_LINE_LENGTH;
      // a chunk must not start or end with a space, otherwise it is trimmed while parsing
      while (end > 1 && (text[end] === ' ' || text[end - 1] === ' ')) {
        end--;
      }

      chunks.push(text.slice(0, end));
      text = text.slice(end);
    }

    chunks.push(text);
    return chunks;
  }

  private toArray(value: any): any[] {
    if (value === undefined || value === null) {
      return [];
    }

    return isArray(value) ? value : [value];
  }
}
