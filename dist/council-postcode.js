// Source: Office for National Statistics licensed under the Open Government Licence v.3.0.
// Contains OS data © Crown copyright and database right 2026.
// Contains Royal Mail data © Royal Mail copyright and database right 2026.
export const POSTCODE_SOURCE = Object.freeze({
  title: 'ONS Postcode Directory, November 2026',
  checked: '2026-12-06',
  url: 'https://www.arcgis.com/home/item.html?id=a8d955f6598a42d08d1a3bc2d713dd11',
  licence: 'https://www.ons.gov.uk/methodology/geography/licences',
  attribution: 'Source: Office for National Statistics licensed under the Open Government Licence v.3.0. ' +
    'Contains OS data © Crown copyright and database right 2026. ' +
    'Contains Royal Mail data © Royal Mail copyright and database right 2026.'
});
// Each row is [supported council, sector also assigned to another authority].
// A sector is only a suggestion: it does not establish that a full postcode or address exists.
const sectors = {
  'E12 5': ['newham', true],
  'E12 6': ['newham', false],
  'E12 9': ['newham', false],
  'E13 0': ['newham', false],
  'E13 3': ['newham', false],
  'E13 8': ['newham', false],
  'E13 9': ['newham', false],
  'E15 1': ['newham', true],
  'E15 2': ['newham', true],
  'E15 3': ['newham', false],
  'E15 4': ['newham', false],
  'E15 9': ['newham', false],
  'E16 1': ['newham', false],
  'E16 2': ['newham', false],
  'E16 3': ['newham', false],
  'E16 4': ['newham', false],
  'E16 9': ['newham', false],
  'E20 1': ['newham', false],
  'E20 2': ['newham', true],
  'E20 3': ['newham', true],
  'E3 2': ['newham', true],
  'E3 3': ['newham', true],
  'E6 1': ['newham', false],
  'E6 2': ['newham', false],
  'E6 3': ['newham', false],
  'E6 5': ['newham', false],
  'E6 6': ['newham', false],
  'E6 7': ['newham', false],
  'E6 9': ['newham', false],
  'E7 0': ['newham', true],
  'E7 7': ['newham', false],
  'E7 8': ['newham', false],
  'E7 9': ['newham', true],
  'IG11 0': ['newham', true],
  'IG11 7': ['newham', true],
  'N81 1': ['newham', true],
  'SE1 0': ['southwark', false],
  'SE1 1': ['southwark', false],
  'SE1 2': ['southwark', false],
  'SE1 3': ['southwark', false],
  'SE1 4': ['southwark', false],
  'SE1 5': ['southwark', false],
  'SE1 6': ['southwark', false],
  'SE1 7': ['southwark', true],
  'SE1 8': ['southwark', true],
  'SE1 9': ['southwark', true],
  'SE11 4': ['southwark', true],
  'SE11 5': ['southwark', true],
  'SE11 9': ['southwark', false],
  'SE14 5': ['southwark', true],
  'SE15 1': ['southwark', true],
  'SE15 2': ['southwark', true],
  'SE15 3': ['southwark', false],
  'SE15 4': ['southwark', false],
  'SE15 5': ['southwark', false],
  'SE15 6': ['southwark', false],
  'SE15 9': ['southwark', false],
  'SE16 2': ['southwark', true],
  'SE16 3': ['southwark', true],
  'SE16 4': ['southwark', false],
  'SE16 5': ['southwark', false],
  'SE16 6': ['southwark', false],
  'SE16 7': ['southwark', true],
  'SE16 9': ['southwark', false],
  'SE17 1': ['southwark', false],
  'SE17 2': ['southwark', false],
  'SE17 3': ['southwark', false],
  'SE17 9': ['southwark', false],
  'SE19 1': ['southwark', true],
  'SE1P 4': ['southwark', false],
  'SE1P 5': ['southwark', false],
  'SE1P 6': ['southwark', false],
  'SE21 7': ['southwark', false],
  'SE21 8': ['southwark', true],
  'SE21 9': ['southwark', false],
  'SE22 0': ['southwark', false],
  'SE22 2': ['southwark', false],
  'SE22 8': ['southwark', false],
  'SE22 9': ['southwark', false],
  'SE23 3': ['southwark', true],
  'SE24 0': ['southwark', true],
  'SE24 4': ['southwark', false],
  'SE24 9': ['southwark', true],
  'SE26 6': ['southwark', true],
  'SE4 2': ['southwark', true],
  'SE5 0': ['southwark', true],
  'SE5 5': ['southwark', false],
  'SE5 7': ['southwark', false],
  'SE5 8': ['southwark', true],
  'SE5 9': ['southwark', true],
  'SE8 5': ['southwark', true],
};
export function lookupCouncil(postcode) {
  const result = {status: 'invalid', councils: [], sector: '', requiresConfirmation: true};
  if (typeof postcode !== 'string' || postcode.length > 12) return result;
  const normalized = postcode.trim().toUpperCase();
  const match = /^([A-PR-UWYZ][A-HK-Y]?\d(?:\d|[ABEHMNPRVWXY])?) ?(\d)[ABD-HJLNP-UW-Z]{2}$/.exec(normalized);
  if (!match) return result;
  result.sector = `${match[1]} ${match[2]}`;
  const row = sectors[result.sector];
  result.status = row ? (row[1] ? 'ambiguous' : 'suggested') : 'unknown';
  if (row) result.councils.push(row[0]);
  return result;
}
