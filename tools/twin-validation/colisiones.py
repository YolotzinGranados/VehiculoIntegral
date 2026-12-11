import numpy as np
def intersects(a,b,tol=1e-8):
    ea=np.roll(a,-1,axis=1)-a; eb=np.roll(b,-1,axis=1)-b
    na=np.cross(ea[:,0],ea[:,1]); nb=np.cross(eb[:,0],eb[:,1]); axes=[na,nb]
    axes.extend(np.cross(ea[:,i],eb[:,j]) for i in range(3) for j in range(3))
    axes.extend(np.cross(n,e[:,i]) for n,e in [(na,ea),(nb,eb)] for i in range(3))
    hit=np.ones(len(a),dtype=bool)
    for axis in axes:
        length=np.linalg.norm(axis,axis=1); axis=axis/np.maximum(length[:,None],1e-30)
        pa=np.einsum('nij,nj->ni',a,axis);pb=np.einsum('nij,nj->ni',b,axis)
        hit &= (length<1e-15)|((pa.max(1)+tol>=pb.min(1))&(pb.max(1)+tol>=pa.min(1)))
    return hit
def pair(a,b):
    alo,ahi=a.min(1),a.max(1);blo,bhi=b.min(1),b.max(1);total=0;count=0
    for start in range(0,len(a),64):
        i,j=np.where(np.all((ahi[start:start+64,None,:]+1e-8>=blo[None,:,:])&(bhi[None,:,:]+1e-8>=alo[start:start+64,None,:]),axis=2));i+=start
        total+=len(i)
        if len(i):count+=int(intersects(a[i],b[j]).sum())
    return {'triangle_candidates':total,'surface_contacts':count}
