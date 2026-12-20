// BridgePoint textual persistence. Resolve declarations across all source files
// before assigning implicit IDs or checking state and event references.
function isXtumlText(text) {
    return typeof text === 'string' && (/^\s*within\b/im.test(text) || /^\s*\/\/\s*BP\b/i.test(text));
}

function parseXtumlText(text) {
    return parseXtumlFiles([{name:'input.xtuml',content:text}]);
}

function parseXtumlFiles(files) {
    const classes = new Map();
    const origins = new Set();
    const clean = value => value.trim().replace(/^'|'$/g,'');
    const qualified = value => value.split('::').map(clean).join('::');
    let location = '';

    function fail(message) { throw Error(location + ' — ' + message); }
    function owner(key) {
        if (!key) fail('Deklarasi perilaku memerlukan kelas pemilik');
        if (!classes.has(key)) classes.set(key, {name:key.split('::').at(-1), qualified_name:key,
            attributes:[], operations:[], state_machine:{states:[],events:[],transitions:[]}});
        return classes.get(key);
    }
    function merge(items, key, item) {
        const old = items.find(candidate => candidate[key] === item[key]);
        if (!old) { items.push(item); return; }
        for (const [field,value] of Object.entries(item)) {
            if (value === undefined || value === '') continue;
            if (old[field] !== undefined && old[field] !== '' && JSON.stringify(old[field]) !== JSON.stringify(value))
                fail('Konflik definisi ' + item[key] + ' pada ' + field);
            old[field] = value;
        }
    }
    function parameters(raw) {
        if (!raw?.trim()) return [];
        return raw.split(',').map(part => {
            const match = part.trim().match(/^('?[\w ]+'?)\s*:\s*(\w+)$/);
            if (!match) fail('Parameter tidak dikenali: ' + part);
            return {name:clean(match[1]),type:match[2]};
        });
    }

    for (const file of [...files].sort((a,b) => a.name.localeCompare(b.name))) {
        let scope = '', classScope = '', annotations = {}, recognized = false;
        const lines = file.content.replace(/\r\n?/g,'\n').split('\n');
        for (let i=0;i<lines.length;i++) {
            location = file.name + ':' + (i+1);
            let line = lines[i].trim();
            if (!line || line.startsWith('//')) continue;
            line = line.replace(/\s+\/\/.*$/,'');
            let match;
            if ((match = line.match(/^@(\w+)\((.*?)\)\s*$/))) { annotations[match[1].toLowerCase()] = match[2].replace(/^"|"$/g,''); continue; }
            if ((match = line.match(/^within\s+(.+?)\s+is$/i))) {
                scope = qualified(match[1]); origins.add(scope.split('::')[0]); classScope=''; recognized=true; annotations={}; continue;
            }
            if (/^end\s+within\s*;/i.test(line)) { scope='';classScope='';continue; }
            if ((match = line.match(/^class\s+('[^']+'|\w+)\s+is$/i))) {
                const name = clean(match[1]);
                classScope = scope.split('::').at(-1) === name ? scope : [scope,name].filter(Boolean).join('::');
                const cls = owner(classScope);
                if (annotations.key_letters) cls.key_letters = annotations.key_letters;
                annotations={};recognized=true;continue;
            }
            if (/^end\s+class\s*;/i.test(line)) {classScope='';continue;}
            const current = () => owner(classScope || scope);
            if (classScope && (match=line.match(/^('[^']+'|\w+)\s*:\s*(\w+)\s*;$/))) {
                merge(current().attributes,'name',{name:clean(match[1]),type:match[2],is_id:false});annotations={};continue;
            }
            const readBody = kind => {
                const body=[];
                const end = new RegExp('^\\s*end\\s+' + kind + '\\s*;','i');
                while (++i<lines.length && !end.test(lines[i])) body.push(lines[i]);
                if (i>=lines.length) fail('Blok ' + kind + ' belum ditutup');
                return body.join('\n').trim();
            };
            if ((match=line.match(/^(?:class\s+)?event\s+('[^']+'|\w+)(?:\s*\((.*?)\))?\s*;$/i))) {
                const event={name:clean(match[1]),parameters:parameters(match[2])};
                if (annotations.event_num !== undefined) event.id=Number(annotations.event_num);
                merge(current().state_machine.events,'name',event);
            } else if ((match=line.match(/^state\s+('[^']+'|\w+)\s*(?:\(\s*\))?\s*(is|;)?$/i))) {
                const state={name:clean(match[1])};
                if (annotations.state_num !== undefined) {state.id=Number(annotations.state_num)-1;state.is_initial=state.id===0;}
                if (match[2]?.toLowerCase()==='is') state.entry=readBody('state');
                merge(current().state_machine.states,'name',state);
            } else if ((match=line.match(/^transition\s+('[^']+'|\w+)\s*\[([^\]]+)\]\s*=>\s*('[^']+'|\w+)\s*(is|;)\s*$/i))) {
                const transition={from:clean(match[1]),event:clean(match[2]),to:clean(match[3])};
                if (match[4].toLowerCase()==='is') transition.effect=readBody('transition');
                current().state_machine.transitions.push(transition);
            } else if ((match=line.match(/^(?:class\s+)?operation\s+('[^']+'|\w+)\s*\((.*?)\)\s*(?:return(?:s)?\s+(\w+))?\s*(is|;)\s*$/i))) {
                const op={name:clean(match[1]),parameters:parameters(match[2]),return_type:match[3] || 'void'};
                if(match[4].toLowerCase()==='is')op.body=readBody('operation');
                merge(current().operations,'name',op);
            } else if (/^(?:end\s+)?(?:package|component|model)\b/i.test(line)) {
                recognized=true;
            } else fail('Deklarasi xtUML tidak dikenali: ' + line);
            recognized=true; annotations={};
        }
        if (!recognized) fail('Format xtUML tidak dikenali');
    }
    for (const cls of classes.values()) {
        location=cls.qualified_name;
        const sm=cls.state_machine;
        for (const [items,start] of [[sm.states,0],[sm.events,1]]) {
            const ids = new Set();
            for (const item of items) if (item.id!==undefined) {
                if (!Number.isInteger(item.id) || ids.has(item.id)) fail('Nomor ganda atau tidak valid pada ' + item.name);
                ids.add(item.id);
            }
            let id=start;
            for (const item of items) if(item.id===undefined) {
                while(ids.has(id)) id++;
                item.id=id; ids.add(id++);
            }
            items.sort((a,b)=>a.id-b.id);
        }
        for (const tr of sm.transitions) {
            if (!sm.events.some(event=>event.name===tr.event)) fail('Event tidak dikenal: ' + tr.event);
            for (const name of [tr.from,tr.to]) if (!sm.states.some(state=>state.name===name)) fail('State tidak dikenal: ' + name);
        }
        if (sm.states.length) {
            cls.is_active=true;
            if (!sm.states.some(state=>state.is_initial)) sm.states[0].is_initial=true;
        } else if (!sm.events.length) delete cls.state_machine;
    }
    if (!classes.size) fail('Tidak ada deklarasi kelas');
    return {name:[...origins].sort().join(' + ') || 'UnnamedModel',classes:[...classes.values()],relationships:[]};
}
if (typeof module !== 'undefined') module.exports={parseXtumlText,parseXtumlFiles,isXtumlText};
