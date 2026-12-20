/* Construct a basic control flow graph from the same nodes used by the C emitter. */
function buildActionGraph(ast, source) {
    const nodes = [];
    const lines = source.split('\n');
    const make = (label, line, type) => {
        const node = {id:nodes.length, label, line, type, edges:[]};
        nodes.push(node);
        return node;
    };
    const connect = (from, to, label='') => from.edges.push({to:to.id,label});
    const start = make('Mulai', 0, 'start');
    const end = make('Selesai', 0, 'end');
    function block(statements, next, loop) {
        for (const statement of statements.slice().reverse()) {
            const {kind,t} = statement;
            const node = make(lines[t.line-1].trim(),t.line,kind);
            if (kind === 'if') {
                let other = block(statement.otherwise, next, loop);
                for (let i=statement.branches.length-1;i>=0;i--) {
                    const branch = statement.branches[i];
                    const token = branch.test.t;
                    const condition = i ? make(lines[token.line-1].trim(),token.line,'elif') : node;
                    connect(condition,block(branch.body,next,loop),'Benar');
                    connect(condition,other,'Salah');
                    other=condition;
                }
            } else if (kind === 'while' || kind === 'for') {
                connect(node,block(statement.body,node,{again:node,done:next}),'Ulangi');
                connect(node,next,'Selesai');
            } else if (kind === 'break' || kind === 'continue') {
                if (!loop) throw Error(kind + ' di luar loop pada baris ' + t.line);
                connect(node,kind==='break' ? loop.done : loop.again);
            } else connect(node,kind==='return' ? end : next);
            next=node;
        }
        return next;
    }
    connect(start,block(ast,end,null));
    return nodes;
}
if (typeof module !== 'undefined') module.exports={buildActionGraph};
