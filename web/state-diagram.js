/* A state's coordinates and ports are scoped to its owning machine. */
function diagramClassId(cls) {
    return String(cls.class_id ?? cls.id ?? cls.qualified_name ?? cls.name);
}

function diagramMachines(cls) {
    if (!cls || cls.is_active === false) return [];
    return [['instance', cls.state_machine], ['class', cls.class_state_machine || cls.assigner_state_machine]]
        .filter(([, machine]) => machine);
}

function resolveDiagramClass(model, selectedId) {
    const classes = model.classes || [];
    return classes.find(cls => selectedId !== null && diagramClassId(cls) === selectedId)
        || classes.find(cls => diagramMachines(cls).some(([, machine]) => machine.states?.length))
        || classes[0];
}

function transitionEventLabel(transition, machine) {
    const events = machine.events || [];
    const matches = (left,right) => left != null && right != null && String(left) === String(right);
    const event = events.find(item =>
        matches(item.name,transition.event) ||
        matches(item.name,transition.event_name) ||
        matches(item.event_code,transition.event) ||
        matches(item.event_code,transition.event_id) ||
        matches(item.event_id,transition.event_id) ||
        matches(item.id,transition.event_id));
    const rawLabel = String(transition.label || '');
    const labelParts = rawLabel.match(/^\s*([^(/]+?)\s*(?:\(([^)]+)\))?/);
    const name = transition.event_name || event?.name || transition.event ||
        labelParts?.[1]?.trim() || transition.event_id || '';
    const code = transition.event_code || transition.event_id || event?.event_code ||
        event?.event_id || labelParts?.[2];
    const normalizedName = String(name).replace(/\s+\(/g,'(');
    return code && !normalizedName.endsWith('(' + code + ')')
        ? normalizedName + '(' + code + ')'
        : normalizedName;
}

function transitionSegmentIntersectsBox(segment, box, padding = 0) {
    const left = box.x - padding, right = box.x + box.w + padding;
    const top = box.y - padding, bottom = box.y + box.h + padding;
    if (segment.y1 === segment.y2)
        return segment.y1 > top && segment.y1 < bottom &&
            Math.max(Math.min(segment.x1,segment.x2),left) <
            Math.min(Math.max(segment.x1,segment.x2),right);
    return segment.x1 > left && segment.x1 < right &&
        Math.max(Math.min(segment.y1,segment.y2),top) <
        Math.min(Math.max(segment.y1,segment.y2),bottom);
}

function segmentsTooClose(a,b,clearance) {
    const aHorizontal = a.y1 === a.y2, bHorizontal = b.y1 === b.y2;
    if (aHorizontal && bHorizontal)
        return Math.abs(a.y1-b.y1) < clearance &&
            Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2)) <
            Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2)) + clearance;
    if (!aHorizontal && !bHorizontal)
        return Math.abs(a.x1-b.x1) < clearance &&
            Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2)) <
            Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2)) + clearance;
    const horizontal = aHorizontal ? a : b, vertical = aHorizontal ? b : a;
    const x = vertical.x1, y = horizontal.y1;
    return x >= Math.min(horizontal.x1,horizontal.x2)-clearance &&
        x <= Math.max(horizontal.x1,horizontal.x2)+clearance &&
        y >= Math.min(vertical.y1,vertical.y2)-clearance &&
        y <= Math.max(vertical.y1,vertical.y2)+clearance;
}

function routeBetween(start, end, xs, ys, boxes, routedSegments) {
    const xIndex=new Map(xs.map((value,index)=>[value,index]));
    const yIndex=new Map(ys.map((value,index)=>[value,index]));
    const startNode=yIndex.get(start.y)*xs.length+xIndex.get(start.x);
    const endNode=yIndex.get(end.y)*xs.length+xIndex.get(end.x);
    const nodeWidth=xs.length;
    const encode=(node,direction)=>node*3+direction;
    const initial=encode(startNode,0);
    const distances=new Map([[initial,0]]), previous=new Map(), visited=new Set();
    const heap=[];
    const push=item=>{
        let index=heap.push(item)-1;
        while(index>0){
            const parent=Math.floor((index-1)/2);
            if(heap[parent].distance<=item.distance)break;
            heap[index]=heap[parent];index=parent;
        }
        heap[index]=item;
    };
    const pop=()=>{
        if(!heap.length)return null;
        const first=heap[0],last=heap.pop();
        if(heap.length){
            let index=0;
            while(true){
                const left=index*2+1,right=left+1;
                if(left>=heap.length)break;
                const child=right<heap.length&&heap[right].distance<heap[left].distance?right:left;
                if(heap[child].distance>=last.distance)break;
                heap[index]=heap[child];index=child;
            }
            heap[index]=last;
        }
        return first;
    };
    const blocked=(x1,y1,x2,y2)=>{
        const segment={x1,y1,x2,y2};
        return boxes.some(box=>transitionSegmentIntersectsBox(segment,box,8))||
            routedSegments.some(other=>segmentsTooClose(segment,other,5.1));
    };
    push({state:initial,node:startNode,direction:0,distance:0});
    let destination=null;
    while(heap.length){
        const current=pop();
        if(current.distance!==distances.get(current.state)||visited.has(current.state))continue;
        visited.add(current.state);
        if(current.node===endNode){destination=current.state;break;}
        const x=current.node%nodeWidth,y=Math.floor(current.node/nodeWidth);
        for(const [nextX,nextY,direction] of [[x-1,y,1],[x+1,y,1],[x,y-1,2],[x,y+1,2]]){
            if(nextX<0||nextX>=xs.length||nextY<0||nextY>=ys.length)continue;
            if(blocked(xs[x],ys[y],xs[nextX],ys[nextY]))continue;
            const nextNode=nextY*nodeWidth+nextX,nextState=encode(nextNode,direction);
            const distance=current.distance+Math.abs(xs[nextX]-xs[x])+Math.abs(ys[nextY]-ys[y])+
                (current.direction&&current.direction!==direction?24:0);
            if(distance>=(distances.get(nextState)??Infinity))continue;
            distances.set(nextState,distance);previous.set(nextState,current.state);
            push({state:nextState,node:nextNode,direction,distance});
        }
    }
    if(destination===null)return null;
    const points=[];
    for(let state=destination;state!==undefined;state=previous.get(state)){
        const node=Math.floor(state/3);
        points.push({x:xs[node%nodeWidth],y:ys[Math.floor(node/nodeWidth)]});
        if(state===initial)break;
    }
    return simplifyOrthogonalPoints(points.reverse());
}

function simplifyOrthogonalPoints(points) {
    const simplified = [];
    for (const point of points) {
        const prior = simplified[simplified.length-1];
        if (prior && prior.x === point.x && prior.y === point.y) continue;
        if (simplified.length > 1) {
            const before = simplified[simplified.length-2];
            if ((before.x === prior.x && prior.x === point.x) ||
                (before.y === prior.y && prior.y === point.y)) simplified.pop();
        }
        simplified.push(point);
    }
    return simplified;
}

function orthogonalPath(points) {
    const simplified = simplifyOrthogonalPoints(points);
    let path = 'M ' + simplified[0].x + ' ' + simplified[0].y;
    for (let index=1;index<simplified.length;index++) {
        const prior = simplified[index-1], point = simplified[index];
        path += prior.x === point.x ? ' V ' + point.y : ' H ' + point.x;
    }
    return path;
}

function layoutStateMachine(cls, machine) {
    if (!machine?.states?.length) return null;
    const initialStates = machine.states.filter(state => state.is_initial);
    if (initialStates.length > 1) throw Error('Terdapat beberapa initial state pada ' + cls.name);
    const initial = initialStates[0] || machine.states[0];
    const states = new Map(machine.states.map(state => [state.name, state]));
    if (states.size !== machine.states.length) throw Error('Nama state ganda pada ' + cls.name);
    const internal = new Map();
    const edges = [];
    for (const [index, transition] of (machine.transitions || []).entries()) {
        const {from, to} = transition;
        const label = transitionEventLabel(transition, machine);
        if (!states.has(from)) throw Error('State asal tidak dikenal: ' + from);
        if (transition.kind === 'internal' || transition.is_internal) {
            if (!internal.has(from)) internal.set(from, []);
            internal.get(from).push(label);
            continue;
        }
        if (!states.has(to)) throw Error('State tujuan tidak dikenal: ' + to);
        edges.push({...transition, label, id:'T' + (index+1)});
    }

    const order = [];
    const visited = new Set();
    const outgoing = new Map();
    for (const edge of edges) {
        if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
        outgoing.get(edge.from).push(edge.to);
    }
    for (const start of [initial.name, ...states.keys()]) {
        if (visited.has(start)) continue;
        const queue = [start];
        visited.add(start);
        for (let i = 0; i < queue.length; i++) {
            const name = queue[i];
            order.push(name);
            for (const target of outgoing.get(name) || []) {
                if (!visited.has(target)) { visited.add(target); queue.push(target); }
            }
        }
    }

    const degreeByState=new Map([...states.keys()].map(name=>[name,0]));
    for(const edge of edges){
        degreeByState.set(edge.from,degreeByState.get(edge.from)+1);
        degreeByState.set(edge.to,degreeByState.get(edge.to)+1);
    }
    const labelWidth = label => Math.max(20, label.length * 7.2 + 18);
    const maxLabelWidth = Math.max(0, ...edges.map(edge => labelWidth(edge.label)));
    const stateMetrics = order.map(name => {
        const state = states.get(name);
        const internalLabels = internal.get(name) || [];
        const bodyLines = [];
        for (const [type, source] of [['entry',state.entry || state.entry_action], ['exit',state.exit || state.exit_action]]) {
            if (source) bodyLines.push(type + ' / ' + source.trim().split('\n')[0].slice(0,60));
        }
        bodyLines.push(...internalLabels);
        const portSpan=Math.max(50,(degreeByState.get(name)||0)*14+24);
        const w = Math.max(130,portSpan,name.length * 9 + 56,...bodyLines.map(line => line.length * 8 + 28));
        const h = Math.max(50+bodyLines.length*18,portSpan);
        return {name,state,internalLabels,bodyLines,w,h};
    });

    const cellW = Math.max(...stateMetrics.map(item => item.w));
    const columns = Math.ceil(Math.sqrt(order.length));
    const rows = Math.ceil(order.length / columns);
    const rowFor = new Map(order.map((name,index) => [name,Math.floor(index / columns)]));
    const colFor = new Map(order.map((name,index) => [name,index % columns]));
    const gapX = Math.max(120,maxLabelWidth + 40);
    const gridLeft = Math.max(104,gapX + 32);
    const rowHeights = Array.from({length:rows},(_,row) =>
        Math.max(...stateMetrics.slice(row * columns, (row + 1) * columns).map(item => item.h)));
    const rowGap = Math.max(96,edges.length * 18);
    const rowY = [];
    let cursorY = 44;
    for (let row = 0; row < rows; row++) {
        cursorY += rowGap;
        rowY[row] = cursorY;
        cursorY += rowHeights[row];
    }

    const positions = new Map();
    const stateBoxes = order.map(name => {
        const metric = stateMetrics.find(item => item.name === name);
        const row = rowFor.get(name), column = colFor.get(name);
        const x = gridLeft + column * (cellW + gapX) + (cellW - metric.w) / 2;
        const y = rowY[row] + (rowHeights[row] - metric.h) / 2;
        const box = {id:name,name,is_initial:name === initial.name,is_final:metric.state.is_final,
            bodyLines:metric.bodyLines,w:metric.w,h:metric.h,x,y,hHeader:32,selfCount:metric.internalLabels.length,
            action:[metric.state.entry || metric.state.entry_action,metric.state.exit || metric.state.exit_action].filter(Boolean).join('\n')};
        positions.set(name,{...box,row,column});
        return box;
    });

    const sideDirections = {left:[-1,0],right:[1,0],top:[0,-1],bottom:[0,1]};
    const statePorts = new Map();
    const sideLoads = new Map();
    const addPort = (name,edge,end) => {
        if (!statePorts.has(name)) statePorts.set(name,[]);
        statePorts.get(name).push({edge,end});
    };
    const sideScore = (name,other,side) => {
        const box = positions.get(name), target = positions.get(other);
        const dx = target.x + target.w/2 - box.x - box.w/2;
        const dy = target.y + target.h/2 - box.y - box.h/2;
        const magnitude = Math.hypot(dx,dy) || 1;
        const direction = [dx/magnitude,dy/magnitude];
        const vector=sideDirections[side];
        return (1-(vector[0]*direction[0]+vector[1]*direction[1]))*4+
            (sideLoads.get(name+':'+side)||0)*4;
    };
    for (const edge of edges) {
        addPort(edge.from,edge,'source');
        addPort(edge.to,edge,'target');
    }
    for (const [name,list] of statePorts) {
        list.sort((a,b) => {
            const aOther = positions.get(a.end === 'source' ? a.edge.to : a.edge.from);
            const bOther = positions.get(b.end === 'source' ? b.edge.to : b.edge.from);
            return aOther.y+aOther.h/2-bOther.y-bOther.h/2 ||
                aOther.x+aOther.w/2-bOther.x-bOther.w/2 ||
                Number(a.edge.id.slice(1))-Number(b.edge.id.slice(1)) ||
                a.end.localeCompare(b.end);
        });
        list.forEach((port,index) => {port.index=index;port.count=list.length;});
    }
    const portAt = (name,side,edge,end) => {
        const box = positions.get(name);
        const port = statePorts.get(name).find(item=>item.edge===edge&&item.end===end);
        const inset = 12, fraction = (port.index+1)/(port.count+1);
        if (side === 'left' || side === 'right')
            return {x:side==='right'?box.x+box.w:box.x,y:box.y+inset+(box.h-2*inset)*fraction};
        return {x:box.x+inset+(box.w-2*inset)*fraction,y:side==='bottom'?box.y+box.h:box.y};
    };
    const escapePort = (point,side) => {
        const [dx,dy]=sideDirections[side];
        return {x:point.x+dx*14,y:point.y+dy*14};
    };
    const allBoxes = [...positions.values()];
    const routeMargin=160+edges.length*24;
    const minX = Math.max(20,Math.min(...allBoxes.map(box=>box.x))-routeMargin);
    const maxX = Math.max(...allBoxes.map(box=>box.x+box.w))+routeMargin;
    const minY = Math.max(0,Math.min(...allBoxes.map(box=>box.y))-routeMargin);
    const maxY = Math.max(...allBoxes.map(box=>box.y+box.h))+routeMargin;
    const sideNames=Object.keys(sideDirections);
    const routePorts=edges.flatMap(edge=>sideNames.flatMap(sourceSide=>sideNames.flatMap(targetSide=>[
        escapePort(portAt(edge.from,sourceSide,edge,'source'),sourceSide),
        escapePort(portAt(edge.to,targetSide,edge,'target'),targetSide)
    ])));
    const outerOffsets=Array.from({length:edges.length+1},(_,index)=>index*24);
    const xs=[...new Set([minX,maxX,...outerOffsets.map(offset=>maxX+offset),
        ...routePorts.map(point=>point.x),
        ...allBoxes.flatMap(box=>[box.x-10,box.x+box.w+10])])].sort((a,b)=>a-b);
    const ys=[...new Set([minY,maxY,...outerOffsets.map(offset=>minY+offset),
        ...outerOffsets.map(offset=>maxY+offset),...routePorts.map(point=>point.y),
        ...allBoxes.flatMap(box=>[box.y-10,box.y+box.h+10])])].sort((a,b)=>a-b);
    const routedSegments=[];
    const routedEdges=[];
    const labelBoxes=[];
    const labelTouchesBox=(label,box,padding=4)=>label.x<box.x+box.w+padding&&label.x+label.w>box.x-padding&&
        label.y<box.y+box.h+padding&&label.y+label.h>box.y-padding;
    const labelTouchesSegment=(label,segment,padding=4)=>{
        const left=label.x-padding,right=label.x+label.w+padding;
        const top=label.y-padding,bottom=label.y+label.h+padding;
        if(segment.y1===segment.y2)return segment.y1>=top&&segment.y1<=bottom&&
            Math.max(Math.min(segment.x1,segment.x2),left)<=Math.min(Math.max(segment.x1,segment.x2),right);
        return segment.x1>=left&&segment.x1<=right&&
            Math.max(Math.min(segment.y1,segment.y2),top)<=Math.min(Math.max(segment.y1,segment.y2),bottom);
    };
    const placeLabel=(edge,points)=>{
        edge.lblW=labelWidth(edge.label);
        edge.lblH=20;
        const segments=points.slice(1).map((point,index)=>({x1:points[index].x,y1:points[index].y,x2:point.x,y2:point.y}));
        const candidates=segments.map(segment=>({segment,length:Math.abs(segment.x2-segment.x1)+Math.abs(segment.y2-segment.y1)}))
            .filter(item=>item.length>=20)
            .sort((a,b)=>b.length-a.length);
        for(const {segment} of candidates){
            const horizontal=segment.y1===segment.y2;
            const centerX=(segment.x1+segment.x2)/2,centerY=(segment.y1+segment.y2)/2;
            const placements=[];
            for(let offset=6;offset<=Math.max(maxX-minX,maxY-minY)+60;offset+=22)
                placements.push(...(horizontal
                    ? [{x:centerX-edge.lblW/2,y:segment.y1-edge.lblH-offset},
                        {x:centerX-edge.lblW/2,y:segment.y1+offset}]
                    : [{x:segment.x1-edge.lblW-offset,y:centerY-edge.lblH/2},
                        {x:segment.x1+offset,y:centerY-edge.lblH/2}]));
            for(const position of placements){
                const label={id:edge.id,...position,w:edge.lblW,h:edge.lblH};
                if(label.x<20||label.y<48)continue;
                if(allBoxes.some(box=>labelTouchesBox(label,box))||
                    labelBoxes.some(box=>labelTouchesBox(label,box,5))||
                    routedSegments.some(route=>route.edgeId!==edge.id&&labelTouchesSegment(label,route))||
                    segments.some(route=>route!==segment&&labelTouchesSegment(label,route)))continue;
                edge.lx=label.x;edge.ly=label.y;edge.laneY=horizontal?segment.y1:centerY;
                labelBoxes.push(label);
                return;
            }
        }
        throw Error('Tidak dapat menempatkan label transisi tanpa menutupi diagram: '+edge.label);
    };
    const findRoute=(edge,blockedSegments)=>{
        const options=sideNames.flatMap(sourceSide=>sideNames
            .filter(targetSide=>edge.from!==edge.to||
                (sourceSide!==targetSide&&
                    !(sideDirections[sourceSide][0]===-sideDirections[targetSide][0]&&
                        sideDirections[sourceSide][1]===-sideDirections[targetSide][1])))
            .map(targetSide=>({sourceSide,targetSide,
                score:sideScore(edge.from,edge.to,sourceSide)+sideScore(edge.to,edge.from,targetSide)})))
            .sort((a,b)=>a.score-b.score);
        for(const option of options){
            const start=portAt(edge.from,option.sourceSide,edge,'source');
            const end=portAt(edge.to,option.targetSide,edge,'target');
            const outsideStart=escapePort(start,option.sourceSide);
            const outsideEnd=escapePort(end,option.targetSide);
            const middle=routeBetween(outsideStart,outsideEnd,xs,ys,allBoxes,blockedSegments);
            if(!middle)continue;
            const points=simplifyOrthogonalPoints([start,...middle,end]);
            const segments=points.slice(1).map((point,index)=>({
                x1:points[index].x,y1:points[index].y,x2:point.x,y2:point.y
            }));
            if(segments.some(segment=>blockedSegments.some(other=>segmentsTooClose(segment,other,5.1))))continue;
            return {...option,edge,points,segments};
        }
        return null;
    };
    const refreshRoutingState=()=>{
        routedSegments.length=0;
        sideLoads.clear();
        for(const route of routedEdges){
            routedSegments.push(...route.segments.map(segment=>({...segment,edgeId:route.edge.id})));
            sideLoads.set(route.edge.from+':'+route.sourceSide,(sideLoads.get(route.edge.from+':'+route.sourceSide)||0)+1);
            sideLoads.set(route.edge.to+':'+route.targetSide,(sideLoads.get(route.edge.to+':'+route.targetSide)||0)+1);
        }
    };
    for(const edge of edges){
        let route=findRoute(edge,routedSegments);
        if(!route){
            for(let index=routedEdges.length-1;index>=0&&!route;index--){
                const displaced=routedEdges[index];
                const retained=routedSegments.filter(segment=>segment.edgeId!==displaced.edge.id);
                const candidate=findRoute(edge,retained);
                if(!candidate)continue;
                const displacedRoute=findRoute(displaced.edge,[...retained,...candidate.segments]);
                if(!displacedRoute)continue;
                routedEdges[index]=displacedRoute;
                route=candidate;
                routedEdges.push(route);
                refreshRoutingState();
            }
        }
        if(!route)throw Error('Tidak dapat menemukan jalur transisi: '+edge.label);
        if(!routedEdges.some(item=>item.edge===edge))routedEdges.push(route);
        refreshRoutingState();
    }
    for(const route of routedEdges){
        const {edge,sourceSide,targetSide,points}=route;
        edge.sourceSide=sourceSide;edge.targetSide=targetSide;
        edge.x1=points[0].x;edge.y1=points[0].y;
        edge.x2=points[points.length-1].x;edge.y2=points[points.length-1].y;
        edge.path=orthogonalPath(points);
        edge.segments=route.segments;
        placeLabel(edge,points);
    }

    const right = Math.max(gridLeft + columns * cellW + (columns - 1) * gapX,
        ...routedSegments.map(segment=>Math.max(segment.x1,segment.x2)),
        ...labelBoxes.map(label=>label.x+label.w));
    const bottom = Math.max(cursorY+rowGap,...routedSegments.map(segment=>Math.max(segment.y1,segment.y2)),
        ...labelBoxes.map(label=>label.y+label.h));
    const height = bottom + 52;
    const width = right + gapX + 32;
    const first = positions.get(initial.name);
    return {className:cls.name,stateBoxes, transitions:edges,labelBoxes,
        initCircle:{cx:50,cy:first.y+first.h/2,r:8,targetX:first.x,targetY:first.y+first.h/2,target:initial.name},
        totalStatesInJson:states.size,totalTransitionsInJson:(machine.transitions||[]).length,
        width:Math.max(450,width),height};
}
if (typeof module !== 'undefined') module.exports = {diagramClassId,diagramMachines,resolveDiagramClass,layoutStateMachine};
