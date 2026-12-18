import {webinarArchive} from './generated/archive.mjs';
import {HttpError} from './util.mjs';
import {validateData} from './domain.mjs';

const past=(entry,at)=>Date.parse(entry.date+'T00:00:00Z')+86400000<=at;
export function listArchive(at=Date.now()){
 return webinarArchive.filter(x=>past(x,at)).map(({data,...summary})=>summary);
}
export function archiveBrief(number,at=Date.now()){
 const source=webinarArchive.find(x=>x.number===Number(number)&&past(x,at));
 if(!source)throw new HttpError(404,'That past webinar isn’t available to copy. Choose one from the list.');
 // Revalidate only editable content. Registration records, event IDs, tests,
 // publication numbers and old dates must never enter a new draft.
 return validateData({...source.data,date:'',questions:[],trackingPartners:[],registrationMode:'zoom',registrationUrl:''});
}
