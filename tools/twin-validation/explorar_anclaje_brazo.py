"""Explore raised boom cylinder anchors without modifying the reference GLB."""
import argparse,json
from pathlib import Path
import numpy as np,trimesh
from barrido_brazo import run
p=argparse.ArgumentParser();p.add_argument('source',type=Path);p.add_argument('out',type=Path);a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
for dz in [2,4,6,8,10]:
 s=trimesh.load(a.source,force='scene',process=False)
 U=s.graph.get('piston_boom_cuerpo',frame_from='torreta')[0][:3,3].copy()
 V=s.graph.get('piston_boom_vastago',frame_from='torreta')[0][:3,3].copy()
 U[2]+=dz/1000
 delta=V-U;angle=np.arctan2(delta[2],delta[0]);c=np.cos(angle);q=np.sin(angle)
 for n,anchor in [('piston_boom_cuerpo',U),('piston_boom_vastago',V)]:
  m=np.eye(4);m[:3,:3]=[[c,0,-q],[0,1,0],[q,0,c]];m[:3,3]=anchor
  s.graph.update(frame_from='torreta',frame_to=n,matrix=m,geometry=s.graph[n][1])
 f=a.out/f'candidate-{dz}.glb';f.write_bytes(s.export(file_type='glb'))
 r=run(f);(a.out/f'candidate-{dz}.json').write_text(json.dumps(r,indent=2))
 print(dz,sum(bool(row['contacts']) for row in r['rows']))
