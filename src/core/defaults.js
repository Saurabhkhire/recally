// The schema a brand-new database starts with. After first run the database is
// the source of truth: everything here can be changed in the Customize screen.
const STAGES = ['Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C', 'Series D+', 'Growth'];
const investorOnly = { fieldId: 'person_tags', options: ['Investor'] };

/** Where you met someone. The text links to the event when one with that name is saved. */
export const metFields = (type, event) => [
  { id: `${type}_met`, label: 'Where you met', kind: 'link', target: event },
  { id: `${type}_event_link`, label: 'Event link', kind: 'url' },
];

export const DEFAULT_TYPES = [
  {
    id: 'person', name: 'Person', plural: 'People', icon: 'user',
    fields: [
      { id: 'person_tags', label: 'Tags', kind: 'multiselect', onHome: true,
        options: ['Founder', 'Investor', 'Developer', 'GTM', 'Community', 'Sponsor'] },
      { id: 'person_phone', label: 'Phone number', kind: 'phone' },
      { id: 'person_email', label: 'Email', kind: 'email' },
      { id: 'person_linkedin', label: 'LinkedIn', kind: 'url' },
      { id: 'person_company', label: 'Company', kind: 'link', target: 'company' },
      { id: 'person_role', label: 'Role', kind: 'text' },
      { id: 'person_history', label: 'Previous companies', kind: 'history', target: 'company' },
      ...metFields('person', 'event'),
      { id: 'person_invests', label: 'Invests at', kind: 'multiselect', options: STAGES, showIf: investorOnly },
      { id: 'person_stage', label: 'Stage', kind: 'select', options: STAGES },
      { id: 'person_raised', label: 'Money raised', kind: 'money' },
      { id: 'person_icp', label: 'ICP', kind: 'text' },
      { id: 'person_images', label: 'Images', kind: 'images' },
      { id: 'person_notes', label: 'Notes', kind: 'longtext' },
    ],
  },
  {
    id: 'company', name: 'Company', plural: 'Companies', icon: 'building',
    fields: [
      { id: 'company_website', label: 'Website', kind: 'url' },
      { id: 'company_icp', label: 'ICP', kind: 'text' },
      { id: 'company_stage', label: 'Stage', kind: 'select', options: STAGES, onHome: true },
      { id: 'company_raised', label: 'Money raised', kind: 'money' },
      ...metFields('company', 'event'),
      { id: 'company_images', label: 'Images', kind: 'images' },
      { id: 'company_notes', label: 'Notes', kind: 'longtext' },
    ],
  },
  {
    id: 'event', name: 'Event', plural: 'Events', icon: 'calendar',
    fields: [
      { id: 'event_start', label: 'Starts', kind: 'datetime' },
      { id: 'event_end', label: 'Ends', kind: 'datetime' },
      { id: 'event_venue', label: 'Venue', kind: 'text' },
      { id: 'event_link', label: 'Link', kind: 'url' },
      { id: 'event_description', label: 'Description', kind: 'longtext' },
    ],
  },
];
