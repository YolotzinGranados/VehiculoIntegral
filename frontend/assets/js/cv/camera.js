export class Camera{
 constructor(video){this.video=video;this.stream=null;this.generation=0;}
 async start(onEnded){if(!globalThis.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('Se requiere HTTPS o localhost y una cámara compatible');const g=++this.generation;const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false});if(g!==this.generation){stream.getTracks().forEach(t=>t.stop());throw Error('Inicio cancelado');}this.stream=stream;for(const t of stream.getVideoTracks())t.addEventListener('ended',onEnded,{once:true});this.video.srcObject=stream;try{await this.video.play();}catch(e){this.stop();throw e;}}
 stop(){this.generation++;this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;this.video.pause();this.video.srcObject=null;}
}
