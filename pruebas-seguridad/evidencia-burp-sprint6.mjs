// Preparar/retirar un fixture sintético para capturas REALES en Burp Repeater.
// Uso: node pruebas-seguridad/evidencia-burp-sprint6.mjs preparar | limpiar
// Peticiones y sesiones temporales se guardan en objetos-ataque (excluido de Git).
import 'dotenv/config';
import pg from 'pg';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const BASE='http://localhost:3000';
const dir=path.resolve('pruebas-seguridad/objetos-ataque/burp-s6');
const stateFile=path.join(dir,'sesion-local.json');
const pool=new pg.Pool({host:process.env.DATABASE_HOST,port:Number(process.env.DATABASE_PORT),database:process.env.DATABASE_NAME,user:process.env.DATABASE_USER,password:process.env.DATABASE_PASSWORD});
async function login(email,password) {
  const r=await fetch(BASE+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password}),signal:AbortSignal.timeout(10000)});
  const cookie=r.headers.get('set-cookie')?.split(';')[0];
  if(r.status!==200 || !cookie) throw new Error('No se pudo iniciar sesión de prueba.');
  return cookie;
}
async function limpiar() {
  if(!fs.existsSync(stateFile)) return;
  const s=JSON.parse(fs.readFileSync(stateFile,'utf8'));
  if(!/^[a-f0-9-]{36}$/.test(s.id)) throw new Error('Identificador de fixture inválido.');
  for(const cookie of s.cookies) {
    const r=await fetch(BASE+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie},signal:AbortSignal.timeout(10000)});
    if(!r.ok) throw new Error('No se pudo revocar la sesión de evidencia.');
  }
  await pool.query("DELETE FROM valia.planillas WHERE id=$1 AND nombre_archivo_original=$2",[s.id,'evidencia-burp-s6-'+s.id+'.csv']);
  fs.rmSync(path.resolve('storage/originales',s.id),{force:true});
  for(const n of ['01-dueno.txt','02-idor.txt','03-payload.txt','sesion-local.json']) fs.rmSync(path.join(dir,n),{force:true});
  console.log('Fixture retirado y sesiones de evidencia revocadas.');
}
async function preparar() {
  if(fs.existsSync(stateFile)) throw new Error('Ya hay un fixture: ejecutar limpiar primero.');
  fs.mkdirSync(dir,{recursive:true});
  const emailA=process.env.USUARIO_A || 'carlos@tecnologiaistmena.com';
  const emailB=process.env.USUARIO_B || 'ana@otraempresa.com';
  const id=randomUUID();
  const cookies=[];
  // Guardar estado antes de crear recursos para poder retirarlos si falla el proceso.
  const persistir=()=>fs.writeFileSync(stateFile,JSON.stringify({id,cookies},null,2));
  persistir();
  try {
    cookies.push(await login(emailA,process.env.CLAVE_A || 'Valia123!')); persistir();
    cookies.push(await login(emailB,process.env.CLAVE_B || 'Valia123!')); persistir();
    const usuarios=(await pool.query(`SELECT u.email,uo.id,uo.organizacion_id FROM valia.usuario_organizacion uo
      JOIN valia.usuarios u ON u.id=uo.usuario_id WHERE LOWER(u.email) IN (LOWER($1),LOWER($2)) AND uo.estado='ACTIVA'`,[emailA,emailB])).rows;
    const aa=usuarios.filter(u=>u.email.toLowerCase()===emailA.toLowerCase());
    const bb=usuarios.filter(u=>u.email.toLowerCase()===emailB.toLowerCase());
    if(aa.length!==1 || bb.length!==1 || aa[0].organizacion_id===bb[0].organizacion_id) throw new Error('Se requieren usuarios de dos organizaciones distintas.');
    const original=Buffer.from('fixture sintético Burp Sprint 6\n');
    const ruta=path.resolve('storage/originales',id);
    fs.mkdirSync(path.dirname(ruta),{recursive:true}); fs.writeFileSync(ruta,original,{flag:'wx'});
    const empleado={tipoDocumento:'Cédula',numeroDocumento:'8-123-4567',numeroSeguroSocial:'81234567',nombre:'JUAN',apellido:'PEREZ',sueldo:1000};
    await pool.query(`INSERT INTO valia.planillas
      (id,organizacion_id,cargada_por_usuario_organizacion_id,estado_id,nombre_archivo_original,formato,hash_original,ruta_archivo,estado_integridad)
      VALUES ($1,$2,$3,(SELECT id FROM valia.estados_planilla WHERE codigo='PENDIENTE'),$4,'csv',$5,$6,'VERIFICADA')`,
      [id,aa[0].organizacion_id,aa[0].id,'evidencia-burp-s6-'+id+'.csv',createHash('sha256').update(original).digest('hex'),ruta]);
    await pool.query(`INSERT INTO valia.registros_planilla (planilla_id,numero_fila,datos_normalizados,estado_validacion)
      VALUES ($1,2,$2,'VALIDO')`,[id,JSON.stringify(empleado)]);
    await pool.query(`INSERT INTO valia.eventos_planilla (planilla_id,organizacion_id,usuario_organizacion_id,tipo_actor,tipo_evento,descripcion)
      VALUES ($1,$2,$3,'USUARIO','EVIDENCIA_SEGURIDAD_S6','Evento sintético para comprobar permisos en Burp.')`,[id,aa[0].organizacion_id,aa[0].id]);
    const raiz='/api/planillas/'+id;
    const req=(method,url,cookie,body)=>[`${method} ${url} HTTP/1.1`,'Host: localhost:3000',`Cookie: ${cookie}`,
      'X-Evidencia: VALIA-Sprint6-datos-sinteticos',...(body?['Content-Type: application/json',`Content-Length: ${Buffer.byteLength(body)}`]:[]),'Connection: close','',body||''].join('\r\n');
    fs.writeFileSync(path.join(dir,'01-dueno.txt'),req('GET',raiz+'/eventos',cookies[0]));
    fs.writeFileSync(path.join(dir,'02-idor.txt'),req('GET',raiz+'/eventos',cookies[1]));
    fs.writeFileSync(path.join(dir,'03-payload.txt'),req('PATCH',raiz+'/empleados/0',cookies[0],JSON.stringify({campo:'nombre',valor:'<script>alert(1)</script>'})));
    console.log('Fixture sintético listo: '+id+'. Peticiones privadas preparadas en objetos-ataque/burp-s6.');
  } catch(e) {await limpiar(); throw e;}
}
try {
  if(process.argv[2]==='preparar') await preparar();
  else if(process.argv[2]==='limpiar') await limpiar();
  else throw new Error('Indicar preparar o limpiar.');
} catch(e) {console.error(e.message);process.exitCode=1;}
finally {await pool.end();}
