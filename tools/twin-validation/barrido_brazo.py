import sys,json,hashlib
from pathlib import Path
import numpy as np,trimesh
from colisiones import pair

def run(path):
 s=trimesh.load(path,force='scene',process=False)
 names=list(s.graph.nodes_geometry)
 T={n:s.graph.get(n,frame_from='torreta')[0] for n in names}
 mesh={n:s.geometry[s.graph[n][1]].triangles for n in names}
 P=T['boom'][:3,3]; U=T['piston_boom_cuerpo'][:3,3]; V=T['piston_boom_vastago'][:3,3]
 moving=['boom','stick','bucket','balancin','bieleta','pasador_A','pasador_B','pasador_C','piston_stick_cuerpo','piston_stick_vastago','piston_bucket_cuerpo','piston_bucket_vastago']
 pistons=['piston_boom_cuerpo','piston_boom_vastago']
 fixed=['chasis','torreta','oruga_izquierda','oruga_derecha']
 pairs=[(a,b) for a in moving+pistons for b in fixed if (a,b) not in [('boom','torreta'),('piston_boom_cuerpo','torreta')]]
 pairs += [(a,b) for a in pistons for b in moving if b!='boom']
 pairs += [('boom','bucket')]
 def rot(a):
  c=np.cos(a);s=np.sin(a);return np.array([[c,0,-s],[0,1,0],[s,0,c]])
 def transformed(n,t):return mesh[n]@t[:3,:3].T+t[:3,3]
 rows=[]
 for deg in range(-10,11):
  R=rot(np.deg2rad(deg)); M=np.eye(4);M[:3,:3]=R;M[:3,3]=P-R@P
  mats={n:(M@T[n] if n in moving else T[n].copy()) for n in names}
  end=P+R@(V-P); delta=end-U;angle=np.arctan2(delta[2],delta[0]);length=np.linalg.norm(delta)
  for n,anchor in zip(pistons,[U,end]):mats[n][:3,:3]=rot(angle);mats[n][:3,3]=anchor
  tris={n:transformed(n,mats[n]) for n in names}; contacts={}
  for a,b in pairs:
   x,y=tris[a],tris[b]
   if np.any(x.min((0,1))>y.max((0,1))+1e-8) or np.any(y.min((0,1))>x.max((0,1))+1e-8):continue
   q=pair(x,y)
   if q['surface_contacts']:contacts[a+'/'+b]=q['surface_contacts']
  rows.append(dict(delta_deg=deg,piston_length_mm=round(length*1000,6),ground=[n for n in moving+pistons if tris[n][:,:,2].min()<-1e-8],contacts=contacts))
 return dict(model_sha256=hashlib.sha256(Path(path).read_bytes()).hexdigest(),pivot_m=P.tolist(),base_anchor_m=U.tolist(),moving_anchor_initial_m=V.tolist(),pairs=len(pairs),rows=rows,limitations=['Only boom relative yaw zero, stick and bucket fixed','Surface intersections only, intentional joints excluded','No continuous collision or physical stroke validation'])
if __name__=='__main__':
 r=run(sys.argv[1]);Path(sys.argv[2]).write_text(json.dumps(r,indent=2));print(json.dumps(r,indent=2))
