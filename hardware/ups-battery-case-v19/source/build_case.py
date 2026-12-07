"""Revised UPS case with opposite side controls and shorter supports. Millimetres; hinge sweep not physically verified."""
import json, os
from pathlib import Path
os.environ['XDG_CACHE_HOME']='work/cad-cache'
os.environ['MPLCONFIGDIR']='work/cad-cache/matplotlib'
import cadquery as cq
import numpy as np
import trimesh
R=Path(__file__).resolve().parents[1]
P=json.loads((R/'source/parameters.json').read_text())
W,H,D=P['outside']
T,BASE,LID=P['wall'],P['base'],P['cover']
PCB_Z=P['pcb_underside_z']
MAX_SCREW_LENGTH=P['maximum_screw_shank_length']
HEAD_RECESS=P['head_recess_depth']
UPS_SCREW_LENGTH=P['ups_screw_length']
COVER_SCREW_LENGTH=P['cover_screw_length']
def box(w,h,d,z=0,r=0):
    s=cq.Workplane('XY').box(w,h,d,centered=(True,True,False))
    if r:s=s.edges('|Z').fillet(r)
    return s.translate((0,0,z))
def cyl(x,y,z,d,h):return cq.Workplane('XY').center(x,y).circle(d/2).extrude(h).translate((0,0,z))
def volume(s):return sum(v.Volume() for v in s.solids().vals())
display=[(x,y) for x in (-P['display_pitch'][0]/2,P['display_pitch'][0]/2) for y in (-P['display_pitch'][1]/2,P['display_pitch'][1]/2)]
ups=[(x,y+P['ups_center_y']) for x in (-P['ups_pitch'][0]/2,P['ups_pitch'][0]/2) for y in (-P['ups_pitch'][1]/2,P['ups_pitch'][1]/2)]
closure=[tuple(p) for p in P['cover_mounts']]
# Display-facing shell: original M4 display centres and original head seats.
shell=box(W,H,D-LID,r=6).cut(box(W-2*T,H-2*T,D,BASE,r=3.2))
for x,y in display:
    shell=shell.cut(cyl(x,y,-1,P['display_screw_clearance'],6)).cut(cyl(x,y,BASE-P['display_head_recess_depth'],P['display_head_recess_diameter'],P['display_head_recess_depth']+1))
for x,y in closure:
    diameter=P['cover_lower_boss_diameter'] if y<0 else P['cover_upper_boss_diameter']
    shell=shell.union(cyl(x,y,BASE,diameter,D-LID-BASE))
    # Blind insert socket, plus a smaller blind clearance cavity for the tip.
    shell=shell.cut(cyl(x,y,D-LID-P['insert_shaft_relief_depth'],P['insert_shaft_relief_diameter'],P['insert_shaft_relief_depth']+1))
    shell=shell.cut(cyl(x,y,D-LID-P['insert_pocket_depth'],P['insert_pocket_diameter'],P['insert_pocket_depth']+1))
# Front/display is -Z. The low switch is on -X; the adapter is
# directly opposite on +X, at the same Y/Z centre. The unmarked Ø5 hole stays.
port_y,port_z=P['side_port_height_y'],P['side_port_depth_z']
switch=cq.Workplane('YZ').center(P['switch_height_y'],P['switch_depth_z']).circle(P['switch_hole']/2).extrude(8,both=True).translate((-W/2,0,0))
ps=cq.Workplane('YZ').center(port_y,port_z).circle(P['power_input_hole']/2).extrude(8,both=True).translate((W/2,0,0))
extra=cq.Workplane('YZ').center(P['extra_hole_height_y'],P['extra_hole_depth_z']).circle(P['extra_hole_diameter']/2).extrude(8,both=True).translate((W/2,0,0))
shell=shell.cut(switch).cut(ps).cut(extra)
# Reduce rearward projection only below the UPS envelope, keeping the original
# display mounting plane and its 74 x 74 pattern fixed.
start=P['taper_starts_y'];bottom=P['bottom_edge_depth'];slope=(D-bottom)/(start+H/2)
cover_z=P['sloped_cover_vertical_thickness']
outer_join=start;inner_join=start+(cover_z-LID)/slope
low=-H/2-1;high=H/2+1
outer_low=D+slope*(low-start);inner_low=outer_low-cover_z
outer_profile=cq.Workplane('YZ').polyline([(low,-1),(high,-1),(high,D),(outer_join,D),(low,outer_low)]).close().extrude(W/2+1,both=True)
inner_profile=cq.Workplane('YZ').polyline([(low,-1),(high,-1),(high,D-LID),(inner_join,D-LID),(low,inner_low)]).close().extrude(W/2+1,both=True)
shell=shell.intersect(inner_profile)
lid=box(W,H,D,r=6).intersect(outer_profile).cut(inner_profile)
assert cover_z/(1+slope*slope)**.5>=T

assert abs((D-LID-PCB_Z-1.6)-P['ups_spacer_height'])<1e-8
for x,y in ups:
    lid=lid.union(cyl(x,y,PCB_Z+1.6,6.8,P['ups_spacer_height']))
for group,diameter in [(ups,P['ups_screw_clearance']),(closure,P['screw_clearance'])]:
    for x,y in group:
        lid=lid.cut(cyl(x,y,0,diameter,D+1))
        lid=lid.cut(cyl(x,y,D-HEAD_RECESS,P['head_recess_diameter'],HEAD_RECESS+1))
# Rear ventilation, clear of the screw seats and supports.
for x in (-24,-12,0,12,24):
    vent=cq.Workplane('XY').center(x,0).slot2D(26,3.6,90).extrude(6).translate((0,0,D-LID-1))
    lid=lid.cut(vent)
# Centre the outlet on the angled lower cover, normal to its face.
out_x,out_y=P['power_output_center_x'],P['power_output_center_y']
out_z=D+slope*(out_y-start)
out_normal=cq.Vector(0,-slope,1).normalized()
out_plane=cq.Plane(origin=(out_x,out_y,out_z),xDir=(1,0,0),normal=out_normal)
out=cq.Workplane(out_plane).rect(*P['power_output_cutout']).extrude(8,both=True)
lid=lid.cut(out)
assert volume(lid.intersect(out))<1e-5
refpath=R/'source/UPS_Module_3S_manufacturer_reference.step'
ref=cq.importers.importStep(str(refpath)).rotate((0,0,0),(0,0,1),90).translate((0,P['ups_center_y'],PCB_Z))
# Modelled straight switch neck: Ø13 mm, 18 mm from the outside face.
switch_neck=cq.Workplane('YZ').center(P['switch_height_y'],P['switch_depth_z']).circle(P['switch_hole']/2).extrude(18).translate((-W/2,0,0))
assert volume(switch_neck.intersect(ref))<1e-5
out_stub=cq.Workplane(out_plane).rect(*P['power_output_cutout']).extrude(-14)
assert volume(out_stub.intersect(ref))<1e-5
parts={'shell':shell,'cover':lid,'ups':ref}
payload={}
for name,s in parts.items():
    assert s.val().isValid(),name
    assert len(s.solids().vals())==1,name
    part_name={'shell':'01_display_case_body','cover':'02_UPS_back_cover','ups':'UPS_REFERENCE_DO_NOT_PRINT'}[name]
    cad_path=R/('source' if name=='ups' else 'CAD')/(part_name+'.step')
    mesh_path=R/('source' if name=='ups' else 'STL')/(part_name+'.stl')
    print_solid=s.rotate((0,0,0),(1,0,0),180).translate((0,0,D)) if name=='cover' else s
    cq.exporters.export(s,str(cad_path))
    cq.exporters.export(print_solid,str(mesh_path),tolerance=.05,angularTolerance=.1)
    m=trimesh.load_mesh(mesh_path)
    parent=list(range(len(m.vertices)))
    def find(v):
        while parent[v]!=v:parent[v]=parent[parent[v]];v=parent[v]
        return v
    for face in m.faces:
        a=find(int(face[0]))
        for b in face[1:]:parent[find(int(b))]=a
    assert len({find(int(v)) for v in m.faces.flatten()})==1,name
    if name!='ups':
        assert abs(m.bounds[0,2])<1e-5,(name,m.bounds)
        assert all(v<256 for v in m.extents[:2]),name
    assert m.is_watertight and m.is_winding_consistent,name
    vertices,triangles=s.val().tessellate(.18,.2)
    payload[name]={'positions':[[round(v.x,3),round(v.y,3),round(v.z,3)] for v in vertices],'indices':[list(t) for t in triangles]}
intersections={k:volume(a.intersect(b)) for k,a,b in [('shell_cover',shell,lid),('shell_ups',shell,ref),('cover_ups',lid,ref)]}
assert all(v<1e-5 for v in intersections.values()),intersections
assert volume(shell.intersect(extra))<1e-5
# Check all requested openings are clear at their respective panel planes.
assert volume(shell.intersect(switch))<1e-5
assert volume(shell.intersect(ps))<1e-5
assert volume(shell.intersect(out))<1e-5
seat=D-HEAD_RECESS
screw_checks=[]
for x,y in ups:
    shaft=cyl(x,y,seat-UPS_SCREW_LENGTH,P['screw_diameter'],UPS_SCREW_LENGTH)
    overlaps={name:volume(shaft.intersect(s)) for name,s in parts.items()}
    assert all(v<1e-5 for v in overlaps.values()),('UPS screw collision',x,y,overlaps)
    screw_checks.append({'group':'UPS','xy_mm':[x,y],'length_mm':UPS_SCREW_LENGTH,'intersection_mm3':overlaps})
insert_top=D-LID-P['insert_recess'];insert_bottom=insert_top-P['insert_length']
cover_tip=seat-COVER_SCREW_LENGTH
relief_bottom=D-LID-P['insert_shaft_relief_depth']
cover_engagement=max(0,insert_top-max(cover_tip,insert_bottom))
assert abs(cover_engagement-P['insert_length'])<1e-6
assert cover_tip>=relief_bottom+.5
assert insert_bottom>=D-LID-P['insert_pocket_depth']
for x,y in closure:
    shaft=cyl(x,y,cover_tip,P['screw_diameter'],COVER_SCREW_LENGTH)
    assert volume(shell.intersect(shaft))<1e-5
    assert volume(lid.intersect(shaft))<1e-5
assert max(UPS_SCREW_LENGTH,COVER_SCREW_LENGTH)<=MAX_SCREW_LENGTH
# Display screws seat inside the open shell; they cross only the base, not
# the enclosure depth. Existing spacers/receiver determine their final length.
display_exit=BASE-P['display_head_recess_depth']
report={'status':'Digital checks passed; physical hardware and hinge fit not verified','outside_mm':[W,H,D],'display_mount_pitch_mm':[74,74],'display_clearance_mm':P['display_screw_clearance'],'ups_mount_pitch_mm':[86,46],'ups_clearance_mm':P['ups_screw_clearance'],'head_recess_diameter_mm':4.4,'head_recess_depth_mm':1.2,'screw_head_thickness_mm':1.0,'switch_hole_mm':P['switch_hole'],'left_adapter_hole_mm':P['power_input_hole'],'sloped_cover_5v_cutout_mm':P['power_output_cutout'],'side_reference':P['side_reference'],'side_port_centres_mm':{'adapter':[W/2,port_y,port_z],'5v_output':[out_x,out_y,out_z],'switch':[-W/2,P['switch_height_y'],P['switch_depth_z']]},'bottom_closed':True,'extra_left_hole_mm':P['extra_hole_diameter'],'extra_left_hole_center_mm':[W/2,P['extra_hole_height_y'],P['extra_hole_depth_z']],'bottom_edge_depth_mm':bottom,'taper_starts_y_mm':start,'sloped_cover_normal_thickness_mm':cover_z/(1+slope*slope)**.5,'hinge_sweep_verified':False,'holder_floor_gap_mm':PCB_Z-21.5-BASE,'reference_intersections_mm3':intersections,'notes':['Display mounts use original M4 hardware; UPS and cover fasteners remain M2.','Upper depth 44 mm; lower edge 12 mm. Hinge motion is not yet measured.','Manufacturer reference omits component and plug details.']}
report['cover_output_normal']=out_normal.toTuple()
report['ups_spacer_height_mm']=P['ups_spacer_height']
report['ups_centre_offset_y_mm']=P['ups_center_y']
report['previous_switch_and_rectangle_closed']=True
report['switch_neck_reference_mm']={'diameter':P['switch_hole'],'depth_from_outside':18,'UPS_intersection_mm3':0}
report['outlet_straight_envelope_depth_from_outside_mm']=14
report['UPS_screw_tip_beyond_PCB_mm']=PCB_Z-(seat-UPS_SCREW_LENGTH)
report['display_head_radial_overlap_mm']=(P['display_head_reference_diameter']-P['display_screw_clearance'])/2
report['display_head_recess_mm']=[P['display_head_recess_diameter'],P['display_head_recess_depth']]
report['ups_support_wall_mm']=(6.8-P['ups_screw_clearance'])/2
report['ups_head_radial_overlap_mm']=(P['head_diameter']-P['ups_screw_clearance'])/2
report['cover_inserts']={'count':4,'measured_outside_diameter_mm':P['insert_outer_diameter'],'measured_length_mm':P['insert_length'],'pocket_diameter_mm':P['insert_pocket_diameter'],'pocket_depth_mm':P['insert_pocket_depth'],'mouth_recess_mm':P['insert_recess'],'tip_clearance_mm':cover_tip-relief_bottom,'locations_mm':closure,'minimum_radial_plastic_mm':(P['cover_lower_boss_diameter']-P['insert_pocket_diameter'])/2,'dimensions_from':'User confirmed Ø3 mm x 5 mm M2 inserts','physical_fit_verified':False}
report['screws']={'maximum_length_mm':MAX_SCREW_LENGTH,'ups_length_mm':UPS_SCREW_LENGTH,'cover_length_mm':COVER_SCREW_LENGTH,'cover_engagement_mm':cover_engagement,'display_base_stack_mm':display_exit,'display_external_length_available_with_20mm_screw':MAX_SCREW_LENGTH-display_exit,'display_receiver_and_spacer_fit_verified':False,'ups_shaft_clearance_checks':screw_checks}
(R/'source/mesh-data.json').write_text(json.dumps(payload,separators=(',',':')))
(R/'validation.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))

assembly=cq.Assembly(name='UPS_only_case')
assembly.add(shell,name='01_display_case_body',color=cq.Color(.20,.44,.65))
assembly.add(lid,name='02_UPS_back_cover',color=cq.Color(.88,.49,.20))
assembly.save(str(R/'CAD/UPS_case_assembly.step'))
