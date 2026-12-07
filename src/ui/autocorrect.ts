// Word-style AutoCorrect: common misspellings fixed as you finish a word (space, Enter or punctuation).
const LIST = `teh:the adn:and hte:the taht:that thier:their recieve:receive recieved:received beleive:believe belive:believe acheive:achieve acheived:achieved
wich:which whihc:which becuase:because becasue:because beacuse:because bacause:because definately:definitely definatly:definitely definetly:definitely
seperate:separate seperately:separately occured:occurred occurence:occurrence occuring:occurring untill:until wierd:weird freind:friend freinds:friends
goverment:government govenment:government enviroment:environment enviromental:environmental neccessary:necessary necessery:necessary neccesary:necessary
accomodate:accommodate accomodation:accommodation adress:address arguement:argument begining:beginning calender:calendar commited:committed
comittee:committee concious:conscious consistant:consistent dependant:dependent desicion:decision diffrent:different diffrence:difference
dissapear:disappear dissapoint:disappoint embarass:embarrass existance:existence explaination:explanation familar:familiar finaly:finally
foriegn:foreign fourty:forty gaurd:guard happend:happened harrass:harass immediatly:immediately independant:independent intrest:interest
knowlege:knowledge lenght:length libary:library liason:liaison lisence:licence maintainance:maintenance millenium:millennium mispell:misspell
noticable:noticeable occassion:occasion persue:pursue posession:possession prefered:preferred priviledge:privilege probaly:probably
pronounciation:pronunciation publically:publicly recomend:recommend refered:referred relevent:relevant religous:religious remeber:remember
repitition:repetition resistence:resistance rythm:rhythm sieze:seize similiar:similar sentance:sentence succesful:successful sucessful:successful
suprise:surprise tommorow:tomorrow tomorow:tomorrow tounge:tongue truely:truly unfortunatly:unfortunately unneccessary:unnecessary vaccum:vacuum
wether:whether writting:writing youre:you're dont:don't doesnt:doesn't didnt:didn't cant:can't wont:won't isnt:isn't wasnt:wasn't arent:aren't
couldnt:couldn't shouldnt:shouldn't wouldnt:wouldn't im:I'm ive:I've id:I'd ill:I'll thats:that's theres:there's whats:what's lets:let's
alot:a lot aswell:as well infact:in fact incase:in case eachother:each other noone:no one
equlibrium:equilibrium equilibirum:equilibrium elasticty:elasticity elastisity:elasticity inflaton:inflation unemployement:unemployment
govermental:governmental ecomony:economy economny:economy econmics:economics demmand:demand suply:supply suppley:supply monopolly:monopoly
oligopolly:oligopoly profitt:profit revenu:revenue maximise:maximise maximize:maximise minimize:minimise
voltege:voltage curent:current resistanse:resistance resistence:resistance ressistance:resistance circut:circuit cirucit:circuit
electon:electron electons:electrons accelaration:acceleration acceleraton:acceleration velocty:velocity momentem:momentum frequancy:frequency
wavelenght:wavelength amplitute:amplitude potental:potential dervative:derivative differentation:differentiation integeration:integration
intergration:integration intergral:integral equasion:equation equaiton:equation fucntion:function functon:function quadratc:quadratic
paralell:parallel parrallel:parallel perpindicular:perpendicular hypothisis:hypothesis hypotheses:hypotheses experiement:experiment
`;
const MAP = new Map(LIST.trim().split(/\s+/).map((p) => { const i = p.indexOf(":"); return [p.slice(0, i), p.slice(i + 1).replace(/_/g, " ")] as [string, string]; }));
// "a lot" etc. are written with a space in the list via the value; nothing else to do
export function correctWord(w: string): string | null {
  if (w === "i") return "I";
  const lo = w.toLowerCase(), fix = MAP.get(lo);
  if (!fix || fix === lo) return null;
  if (w[0] === w[0].toUpperCase() && w[0] !== w[0].toLowerCase()) return fix[0].toUpperCase() + fix.slice(1);
  return fix;
}
/** Run on a key that ends a word inside a contentEditable: fixes the word just typed in place. Returns true if it changed something. */
export function autocorrectAtCaret(): boolean {
  const sl = window.getSelection(); if (!sl || !sl.isCollapsed || !sl.rangeCount) return false;
  const node = sl.anchorNode, off = sl.anchorOffset;
  if (!node || node.nodeType !== Node.TEXT_NODE) return false;
  const before = (node.textContent ?? "").slice(0, off);
  const m = before.match(/([A-Za-z']+)$/); if (!m) return false;
  // capitalise the first word of a sentence too
  const start = off - m[1].length, prev = before.slice(0, start);
  let fix = correctWord(m[1]);
  const sentenceStart = /(^|[.!?]\s+)$/.test(prev) && (prev.length > 0 || node.previousSibling == null) && /^[a-z]/.test(m[1]) && m[1].length > 1;
  if (sentenceStart && prev.length > 0) fix = (fix ?? m[1]).replace(/^./, (ch) => ch.toUpperCase());
  if (!fix || fix === m[1]) return false;
  const r = document.createRange(); r.setStart(node, start); r.setEnd(node, off);
  sl.removeAllRanges(); sl.addRange(r);
  document.execCommand("insertText", false, fix);
  return true;
}
