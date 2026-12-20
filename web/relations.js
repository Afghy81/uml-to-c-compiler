// Bounded association extent used by generated C for navigation in either direction.
function associationSources(){
    return {'uml_links.h':
'#pragma once\n#include "runtime_c/uml_types.h"\nvoid uml_link(unsigned id, void *left, void *right, void *association, bool leftMany, bool rightMany);\nvoid uml_unlink(unsigned id, void *left, void *right, void *association);\nvoid uml_forget(void *instance);\nvoid *uml_navigate(unsigned id, void *from, unsigned fromRole, unsigned toRole, size_t index);\n',
'uml_links.c':[
'#include "uml_links.h"','#include "runtime_c/uml_port.h"','#include <stdlib.h>',
'typedef struct { unsigned id; void *role[3]; } Link;',
'static Link links[UML_MAX_ASSOC_LINKS];',
'void uml_link(unsigned id, void *left, void *right, void *association, bool leftMany, bool rightMany) {',
'    if (!left || !right) { UML_ERROR_HOOK(UML_ERR_NULL_POINTER, "Cannot relate null endpoints"); abort(); }',
'    size_t slot = UML_MAX_ASSOC_LINKS;',
'    for (size_t i=0;i<UML_MAX_ASSOC_LINKS;i++) {',
'        Link edge=links[i];',
'        if (!edge.role[0]) {slot=i; continue;}',
'        if (edge.id!=id) continue;',
'        if (edge.role[0]==left && edge.role[1]==right && edge.role[2]==association) return;',
'        if ((!rightMany && edge.role[0]==left) || (!leftMany && edge.role[1]==right) || (association && association==edge.role[2])) {',
'            UML_ERROR_HOOK(UML_ERR_RELATE_FAILED, "Relationship multiplicity or association identity violated"); abort();',
'        }',
'    }',
'    if(slot==UML_MAX_ASSOC_LINKS) { UML_ERROR_HOOK(UML_ERR_RELATE_FAILED, "Association link extent exhausted"); abort(); }',
'    links[slot]=(Link){id,{left,right,association}};',
'}',
'void uml_unlink(unsigned id, void *left, void *right, void *association) {',
'    for(size_t i=0;i<UML_MAX_ASSOC_LINKS;i++){ Link edge=links[i];',
'        if(edge.id==id && edge.role[0]==left && edge.role[1]==right && edge.role[2]==association) links[i]=(Link){0};',
'    }',
'}',
'void uml_forget(void *instance) {',
'    for(size_t i=0;i<UML_MAX_ASSOC_LINKS;i++) for(unsigned r=0;r<3;r++) if(links[i].role[r]==instance) links[i]=(Link){0};',
'}',
'void *uml_navigate(unsigned id, void *from, unsigned fromRole, unsigned toRole, size_t index){',
'    if (!from || index>=UML_MAX_ASSOC_LINKS) return NULL;',
'    Link edge=links[index];',
'    return edge.id==id && edge.role[fromRole]==from ? edge.role[toRole] : NULL;',
'}',''].join('\n')};
}
if(typeof module!=='undefined')module.exports=associationSources;
