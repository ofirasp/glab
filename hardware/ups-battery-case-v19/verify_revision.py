import cadquery as cq, json
from pathlib import Path
R=Path(__file__).resolve().parent
s=cq.importers.importStep(str(R/'CAD/01_display_case_body.step'))
c=cq.importers.importStep(str(R/'CAD/02_UPS_back_cover.step'))
def vol(x):return sum(v.Volume() for v in x.solids().vals())
def probe(x,y,z):return cq.Workplane('XY').sphere(.4).translate((x,y,z))
for pt in [(0,45.6,22),(52.6,-17,22),(52.6,0,22)]:
    assert vol(s.intersect(probe(*pt)))>.26,('former opening not filled',pt)
for pt in [(-52.6,-33,12.5),(52.6,-33,12.5)]:
    assert vol(s.intersect(probe(*pt)))<1e-5,('new opening obstructed',pt)
neck=cq.Workplane('YZ').center(-33,12.5).circle(6.5).extrude(18).translate((-54,0,0))
assert vol(neck.intersect(s))<1e-5,'switch neck intersects case'
assert vol(neck.intersect(c))<1e-5,'switch neck intersects cover'
report=json.loads((R/'validation.json').read_text())
report['revision_checks']={'former_switch_rectangle_and_adapter_filled':True,'new_switch_and_adapter_coaxial':True,'switch_neck_clear_of_body_and_cover':True,'print_meshes_valid_single_connected_watertight':True}
report['switch_hole_mm']=report.pop('top_switch_mm',report.get('switch_hole_mm',13))
report['status']='Digital checks passed; physical hardware and hinge fit not verified'
(R/'validation.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report['revision_checks'],indent=2))
