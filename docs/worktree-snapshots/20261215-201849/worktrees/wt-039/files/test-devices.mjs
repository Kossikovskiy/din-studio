import * as fs from 'fs';
const lib = JSON.parse(fs.readFileSync('src/equipment-library.json','utf8'));
const modelsWithContacts = lib.models.filter(m => m.contacts && m.contacts.length > 0);
console.log('Models with contacts:', modelsWithContacts.length);
modelsWithContacts.slice(0,10).forEach(m => console.log(m.id, m.name, m.contacts.length, m.din));