import { expect } from 'chai';
import { readFileSync, readdirSync } from 'fs';
import { ParseText } from '../../src/ToJSON/parsing/parsing';
import { ConvertToGedcom } from '../../src/ToGedcom/convert';

const options = readFileSync('options/version551.yaml', 'utf8');

function RoundTrip(text: string) {
  const first = ParseText(text, options).Object;
  const gedcom = ConvertToGedcom(first, options);
  const second = ParseText(gedcom, options).Object;
  return { first, second, gedcom };
}

describe('ToGedcom', () => {
  it('parses sub tags below pointer and place values (string parents)', () => {
    const { first, second } = RoundTrip(`
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME John /Doe/
1 BIRT
2 PLAC Greene, Tennessee, USA
3 MAP
4 LATI N1
4 LONG E2
0 TRLR`);

    expect(first).to.deep.equal(second);
  });

  it('converts names, relations and notes back', () => {
    const { first, second, gedcom } = RoundTrip(`
0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME John /Doe/
2 GIVN John
2 SURN Doe
1 FAMS @F1@
0 @I2@ INDI
1 NAME Jane /Doe/
2 GIVN Jane
2 SURN Doe
1 FAMC @F1@
0 @F1@ FAM
1 HUSB @I1@
1 CHIL @I2@
0 @N1@ NOTE
1 CONC first
1 CONT second
0 TRLR`);

    expect(gedcom).to.contain('1 FAMS @F1@');
    expect(gedcom).to.contain('1 FAMC @F1@');
    expect(gedcom).to.contain('0 @N1@ NOTE\n1 CONC first\n1 CONT second');
    expect(second).to.deep.equal(first);
  });

  it('restores repeated tags, multiple names and date sub tags', () => {
    const { first, second, gedcom } = RoundTrip(`
0 @I1@ INDI
1 NAME Henry /Tudor/
2 GIVN Henry
2 SURN Tudor
1 NAME Henry /VII Tudor/
2 GIVN Henry
2 SURN VII Tudor
1 BIRT
2 DATE 1456
2 PLAC Pembroke
1 BIRT
2 DATE 1457
2 PLAC Wales
1 DEAT
2 DATE 1509
3 SOUR @S1@
1 FAMC @F1@
2 PEDI adopted
0 @S1@ SOUR
1 TITL Book
0 @SUBM@ SUBM
1 ADDR
2 CONT
2 CONT
0 TRLR`);

    expect(gedcom).to.contain('2 SURN VII Tudor');
    expect(gedcom).to.contain('2 PEDI adopted');
    expect(second).to.deep.equal(first);
  });

  const exampleFiles = readdirSync('examples').filter((f) => f.endsWith('.ged'));

  describe('crafted json', () => {
    const write = (json: any) => ConvertToGedcom(json, options);

    it('handles missing json and config', () => {
      expect(write(undefined)).to.equal('0 TRLR\n');
      expect(ConvertToGedcom({ Individuals: [] }, 'null')).to.equal('0 TRLR\n');
      expect(ConvertToGedcom({ Individuals: [] }, 'Version: 1')).to.equal('0 TRLR\n');
      expect(write({ Unknown: 1, Individuals: { Id: '@I1@', Unknown: 1 } })).to.equal('0 @I1@ INDI\n0 TRLR\n');
      expect(() => ConvertToGedcom({ Individuals: [] }, 'Definition: []')).to.not.throw();
    });

    it('keeps objects created by empty tags stable', () => {
      const { first, second, gedcom } = RoundTrip(`
0 @I1@ INDI
1 NAME Francois /Capet/
2 GIVN Francois
2 NICK
2 SURN Capet
1 BIRT
2 TYPE
0 @R1@ TITL The Book
1 ABBR Book
0 TRLR`);

      expect(first).to.deep.include({ Title: { Value: '@R1@', Abbreviation: 'Book' } });
      expect(gedcom).to.contain('0 @R1@ TITL');
      expect(second).to.deep.equal(first);
      expect(RoundTrip(gedcom).gedcom).to.equal(gedcom);
    });

    it('works with definitions without property', () => {
      const config = 'Definition:\n  - Tag: INDI\n    CollectAs: Individuals\n  - Tag: NOTE\n    CollectAs: Nt\n  - Tag: X\n    CollectAs: Xs';

      expect(ConvertToGedcom({ Xs: ['v'] }, config)).to.equal('0 X\n0 TRLR\n');
      expect(ConvertToGedcom({ Individuals: [{ Id: null, Nt: { Text: 'a' } }] }, config)).to.equal('0 INDI\n1 NOTE\n2 CONC a\n0 TRLR\n');
    });

    it('writes records given as plain values', () => {
      expect(write({ Individuals: ['@I1@', 'I2'], Head: { Version: '5.5.1' } })).to.equal('0 HEAD\n1 VERS 5.5.1\n0 @I1@ INDI\n0 INDI\n0 TRLR\n');
      expect(write({ Notes: [{ Id: '@N1@', Text: 'a\nb' }, { Id: '@N2@', Text: 5 }] })).to.equal('0 @N1@ NOTE\n1 CONC a\n1 CONT b\n0 @N2@ NOTE\n0 TRLR\n');
    });

    it('writes dates without original text', () => {
      const date = (d: any) => write({ Individuals: [{ Id: '@I1@', Birth: { Date: d } }] });

      expect(date({ Value: '1968-04-29T23:00:00.000Z', HasDay: true, HasMonth: true, HasYear: true })).to.contain('2 DATE 30 APR 1968');
      expect(date({ Value: '1968-04-29T23:00:00.000Z', HasYear: true })).to.contain('2 DATE 1968');
      expect(date({ Value: 'invalid', HasYear: true })).to.not.contain('DATE');
      expect(date({})).to.not.contain('DATE');
      expect(date({ Original: '1 JAN 2000 10:30', Source: '@S1@' })).to.contain('2 DATE 1 JAN 2000\n3 TIME 10:30\n3 SOUR @S1@');
    });

    it('writes names with leftovers and sub tags', () => {
      const names = (individual: any) => write({ Individuals: [{ Id: '@I1@', ...individual }] });

      expect(names({ Givenname: 'John', Surname: 'Doe' })).to.contain('1 NAME\n2 GIVN John\n2 SURN Doe');
      expect(names({ Fullname: ['Anna /A/', 'Berta /B/'], Givenname: ['X', 'Y', 'Z'] })).to.contain('1 NAME Anna /A/\n2 GIVN Z\n1 NAME Berta /B/\n2 GIVN Y\n2 GIVN X');
      expect(names({ Fullname: { Value: 'John /Doe/', Givenname: { Nickname: 'Johnny' }, Surname: { Value: 'Doe' }, Note: 'n' }, Givenname: 'John', Surname: 'Doe' })).to.contain('1 NAME John /Doe/');
      expect(names({ Fullname: { Value: 'John /Doe/', Givenname: { Nickname: 'Johnny' } } })).to.contain('2 GIVN');
      expect(names({ Fullname: { Value: 'John /Doe/' }, Givenname: ['John', 'Jim'] })).to.contain('2 GIVN John');
      expect(names({ Fullname: { Nickname: 'x' } })).to.contain('1 NAME');
    });

    it('writes relations', () => {
      const json = {
        Individuals: [
          { Id: '@I1@', Relations: ['@F1@', { Value: '@F2@', Pedigree: 'adopted' }, '@F3@'] },
          { Id: '@I2@', Relations: '@F1@', SealingChild: { Date: { Original: '1 JAN 2000' }, Relations: ['@F1@', { Id: '@F2@' }] } },
        ],
        Relations: [{ Id: '@F1@', Children: '@I1@' }, { Id: '@F2@', Children: ['@I1@'] }],
      };
      const result = write(json);

      expect(result).to.contain('1 FAMC @F1@');
      expect(result).to.contain('1 FAMC @F2@\n2 PEDI adopted');
      expect(result).to.contain('1 FAMS @F3@');
      expect(result).to.contain('1 FAMS @F1@');
      expect(result).to.contain('2 FAMC @F1@\n2 FAMC @F2@');
    });

    it('splits repeated tags and keeps own values', () => {
      const result = write({
        Individuals: [
          {
            Id: '@I1@',
            Birth: { Date: [{ Original: '1900' }, { Original: '1901' }], Place: ['A'], Note: 'x' },
            Events: [{ Name: ['Event', 'Sub'], Type: 'T' }],
            EMail: 'a@b',
            Death: { Date: { Original: '1950' }, Place: ['P1', 'P2'], Cause: null },
          },
        ],
      });

      expect(result).to.contain('1 BIRT\n2 DATE 1900');
      expect(result).to.contain('2 PLAC P1');
      expect(result).to.contain('1 EMAIL a@@b');
    });

    it('splits long lines without leading or trailing spaces', () => {
      const text = 'word '.repeat(100).trimEnd();
      const result = write({ Notes: [{ Id: '@N1@', Text: `${text}\n\n${'x'.repeat(450)}` }] });
      const lines = result.split('\n');

      expect(lines.every((l) => l.length <= 210)).to.be.true;
      expect(lines.filter((l) => l.startsWith('1 CONC ')).every((l) => l === l.trimEnd())).to.be.true;
      expect(lines).to.include('1 CONT');
    });
  });

  exampleFiles.forEach((file) => {
    it(`round trip of ${file} results in the same json`, function () {
      this.timeout(60000);

      const { first, second } = RoundTrip(readFileSync(`examples/${file}`, 'utf8'));
      expect(second).to.deep.equal(first);
    });
  });
});
