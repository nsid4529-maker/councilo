const NUMBER = '(?:[1-9]\\d?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const numbers = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const number = value => /^\d+$/.test(value) ? Number(value) : numbers.indexOf(value);
const empty = () => ({adults: '', students: ''});
const match = (text, pattern) => text.match(new RegExp(`^(?:${pattern})$`));

function clause(text) {
  let found;
  if (match(text, `(?:just |only )?me (?:and|with) my (?:${NUMBER} )?(?:kids|young children|children under 18)`))
    return {count: 1};
  if (match(text, 'me,? (?:and )?my (?:partner|husband|wife) and our (?:son|daughter|child|kids|children)'))
    return {minimum: 2};
  if (match(text, 'my (?:flatmate|housemate) (?:has )?moved out so (?:it is|it\'s) just me now'))
    return {count: 1};
  if ((found = match(text, 'i live with my (?:mum|mom|mother|dad|father|grandmother|grandfather) who is (\\d{1,3})')))
    return Number(found[1]) >= 18 && Number(found[1]) <= 120 ? {minimum: 2} : null;
  if ((found = match(text, `(${NUMBER}) of us,? all full time students`)))
    return {count: number(found[1]), all: true};
  if (match(text, 'all full time students'))
    return {all: true};
  if (match(text, 'all students'))
    return {};
  if ((found = match(text, '(?:i am|i\'m) (\\d{1,3})(?: years? old)?')))
    return Number(found[1]) >= 18 && Number(found[1]) <= 120 ? {} : null;
  if (match(text, '(?:(?:i am|i\'m) )?a care leaver'))
    return {};
  if (match(text,
    '(?:i live|i am living) (?:alone|on my own|by myself)|(?:it is |it\'s )?(?:just |only )me|' +
    'i am the only adult(?: in (?:the|my) (?:household|home))?'
  ))
    return {count: 1};
  if (match(text, '(?:i live with my|me and my) (?:partner|husband|wife)|my (?:partner|husband|wife) and i live together'))
    return {minimum: 2};
  if ((found = match(text,
    `i live with (${NUMBER}) (?:other )?(?:full time )?(?:working )?adults?` +
    '(?: who works? (?:full time|part time))?'
  )))
    return {count: number(found[1]) + 1};
  if ((found = match(text,
    `(?:there (?:are|is) |we are |we have |our household has )?(${NUMBER}) (?:full time )?(?:working )?adults?` +
    '(?: (?:in (?:the|our|my) (?:household|home|house)|living (?:here|together)|who works? (?:full time|part time)))?'
  )))
    return {count: number(found[1])};
  if (match(text, '(?:we are|we\'re) (?:all|both) full time students'))
    return {minimum: 2, all: true};
  if (match(text, '(?:all (?:the )?adults(?: here| in (?:our|my|the) household)?|everyone in (?:our|my|the) household) (?:are|is) full time students?'))
    return {all: true};
  if (match(text,
    '(?:no (?:full time )?students(?: (?:here|in (?:our|my|the) household))?|' +
    'none of us (?:are|is) (?:full time )?students|we are (?:all )?non students)'
  ))
    return {none: true};
  if (match(text, '(?:i am|i\'m) a full time student'))
    return {selfStudent: true};
  if (match(text, '(?:i am|i\'m) (?:not a (?:full time )?student|a non student)'))
    return {selfNonstudent: true};
  if ((found = match(text,
    `(${NUMBER}) adult full time students? and (${NUMBER}) (?:non student adults?|adults? who (?:are|is) not (?:a )?students?)`
  )))
    return {count: number(found[1]) + number(found[2]), some: true};
  if (match(text,
    '(?:i am|i\'m) a full time student (?:and|but) my (?:partner|husband|wife) is (?:not a student|a non student)(?: adult)?|' +
    'my (?:partner|husband|wife) is a full time student (?:and|but) (?:i am|i\'m) (?:not a student|a non student)(?: adult)?'
  ))
    return {minimum: 2, some: true};
  if (match(text, '(?:i |we )?(?:work|am working|are working) (?:full time|part time)|(?:i am|i\'m) (?:employed|working|retired|unemployed)'))
    return {};
  return null;
}

// shortcut: only explicit current-household phrases are recognised; expand with regression examples when residents need more wording.
export function inferHousehold(description) {
  if (typeof description !== 'string' || description.length > 500 || !description.trim() || /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(description))
    return empty();
  const text = description.toLowerCase().replace(/[’]/g, "'").replace(/\b(full|non)[‐‑–-]/g, '$1 ').replace(/\s+/g, ' ').trim();
  const facts = [];
  for (const sentence of text.split(/[.!;]+/).map(value => value.trim()).filter(Boolean)) {
    const whole = clause(sentence);
    if (whole) {
      facts.push(whole);
      continue;
    }
    const parts = sentence.split(/,\s*|\s+(?:and|but)\s+|\s+(?=no (?:full time )?students$)/);
    for (const part of parts) {
      const fact = clause(part.trim());
      if (!fact) return empty();
      facts.push(fact);
    }
  }
  const counts = new Set(facts.filter(fact => fact.count).map(fact => fact.count));
  const count = [...counts][0];
  const multiple = facts.some(fact => fact.minimum === 2 || fact.some);
  const has = key => facts.some(fact => fact[key]);
  if (counts.size > 1 || (count === 1 && multiple) ||
      (has('all') && (has('none') || has('some') || has('selfNonstudent'))) ||
      (has('none') && (has('some') || has('selfStudent'))) ||
      (has('selfStudent') && has('selfNonstudent')))
    return empty();
  return {
    adults: count === 1 ? 'one' : count > 1 || multiple ? 'multiple' : '',
    students: has('all') || (count === 1 && has('selfStudent')) ? 'all' :
      has('none') || (count === 1 && has('selfNonstudent')) ? 'none' :
      has('some') ? 'some' : ''
  };
}
