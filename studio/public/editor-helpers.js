export const zones=[['Europe/London','London'],['Europe/Paris','Paris'],['America/New_York','New York'],['America/Chicago','Chicago'],['America/Los_Angeles','Los Angeles'],['Asia/Singapore','Singapore']];
export function zoneLabel(zone,local){
 const date=new Date((local||'2026-01-15T12:00')+'Z');
 const offset=new Intl.DateTimeFormat('en',{timeZone:zone,timeZoneName:'shortOffset'}).formatToParts(Number.isFinite(date.getTime())?date:new Date()).find(p=>p.type==='timeZoneName')?.value;
 const names={'Europe/London':{'GMT':'GMT','GMT+0':'GMT','GMT+1':'BST'},'Europe/Paris':{'GMT+1':'CET','GMT+2':'CEST'},'America/New_York':{'GMT-5':'EST','GMT-4':'EDT'},'America/Chicago':{'GMT-6':'CST','GMT-5':'CDT'},'America/Los_Angeles':{'GMT-8':'PST','GMT-7':'PDT'},'Asia/Singapore':{'GMT+8':'SGT'}};
 return (names[zone]?.[offset]||offset)+' ('+(zones.find(([z])=>z===zone)?.[1]||zone)+')';
}
export function cropLimit(width,height,hero=false){
 const target=hero?[640,760]:[400,400];
 const native=Math.min(width/target[0],height/target[1]);
 return {max:Math.max(1,Math.min(3,Math.floor(native/1.5*20)/20)),small:native<1.5};
}
export function copyTopics(copy){
 return String(copy||'').split('\n').filter(x=>/^\s*[-•]\s+/.test(x)).map(x=>x.replace(/^\s*[-•]\s+/,'').trim()).slice(0,6);
}

export function previewGeometry(container,mobile=false){
 const width=mobile?390:1366,height=mobile?780:900,available=Math.max(0,Number(container)||0),scale=Math.min(1,available/width);
 return {width,height,scale,left:Math.max(0,(available-width*scale)/2),visibleHeight:height*scale};
}
