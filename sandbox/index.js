const { JsonParsing, ParsingOptions, ConvertToGedcom } = require('gedcom.json');

const gedcomText = `0 HEAD
1 SOUR gedcom.json
1 GEDC
2 VERS 5.5.1
2 FORM LINEAGE-LINKED
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Homer /Simpson/
2 GIVN Homer
2 SURN Simpson
1 SEX M
1 BIRT
2 DATE 12 MAY 1956
2 PLAC Springfield
1 FAMS @F1@
0 @I2@ INDI
1 NAME Marge /Bouvier/
2 GIVN Marge
2 SURN Bouvier
1 SEX F
1 FAMS @F1@
0 @I3@ INDI
1 NAME Bart /Simpson/
2 GIVN Bart
2 SURN Simpson
1 SEX M
1 FAMC @F1@
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 MARR
2 DATE 1 APR 1980
0 TRLR
`;

// 1. GEDCOM -> JSON
const options = new ParsingOptions();
options.SetText(gedcomText);

const result = new JsonParsing(options).ParseText();

console.log('=== GEDCOM -> JSON ===');
console.log(JSON.stringify(result.Object, null, 2));
console.log(`Parsed lines: ${result.Statistics.ParsedLinesCount} / ${result.Statistics.LinesCount}`);

// 2. JSON -> GEDCOM (the same definition, which was used for parsing, is needed)
// The JSON could also come from a file: JSON.parse(fs.readFileSync('file.json', 'utf8'))
const gedcom = ConvertToGedcom(result.Object, options.GetConfig());

console.log('\n=== JSON -> GEDCOM ===');
console.log(gedcom);
