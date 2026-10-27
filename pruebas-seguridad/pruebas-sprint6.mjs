// VALIA - Sprint 6. Seguridad: accesos HTTP sobre datos sintéticos locales.
// Ejecutar desde la raíz: node pruebas-seguridad/pruebas-sprint6.mjs
// Esta primera matriz cubre acceso y trazabilidad; no sustituye la suite S5.
// No usa Gemini ni modifica planillas existentes. Crea y retira su propio fixture.
import 'dotenv/config';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync, unlinkSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const BASE = process.env.VALIA_URL || 'http://localhost:3000';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(BASE).hostname)) {
  throw new Error('Este script con fixtures está limitado a un servidor local.');
}
const pool = new pg.Pool({
  host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT),
  database: process.env.DATABASE_NAME, user: process.env.DATABASE_USER,
  password: process.env.DATABASE_PASSWORD,
});
const resultados = [];
const cookies = [];
const id = randomUUID();
const nombre = `seguridad-s6-${id}.csv`;
const ruta = path.resolve('storage/originales', id);
let creado = false;
const fugas = /node_modules|\bat \w+.*\(|invalid input syntax|SELECT\s|INSERT\s|pg-pool|[A-Z]:\\|AIza[\w-]+/i;

async function pedir(rutaApi, { cookie, method = 'GET', json, raw } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (json !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + rutaApi, {
    method, headers, body: raw ?? (json === undefined ? undefined : JSON.stringify(json)),
    redirect: 'manual', signal: AbortSignal.timeout(15000),
  });
  const texto = await r.text();
  let datos;
  try { datos = JSON.parse(texto); } catch {}
  return { status: r.status, texto, datos, cookie: r.headers.get('set-cookie')?.split(';')[0] };
}
function registrar(codigo, caso, esperado, obtenido, ok) {
  resultados.push({ id: codigo, caso, esperado, obtenido, resultado: ok ? 'PASSED' : 'FAILED' });
  console.log(`${ok ? 'PASSED' : 'FAILED'} ${codigo} ${caso}: ${obtenido}`);
}
async function login(email, password) {
  const r = await pedir('/api/auth/login', { method: 'POST', json: { email, password } });
  if (r.status !== 200 || !r.cookie) throw new Error(`Login de prueba no disponible: HTTP ${r.status}`);
  cookies.push(r.cookie);
  return r.cookie;
}
async function principal() {
  console.log(`VALIA - Seguridad Sprint 6 - Acceso y trazabilidad - ${BASE}`);
  const a = await login(process.env.USUARIO_A || 'carlos@tecnologiaistmena.com', process.env.CLAVE_A || 'Valia123!');
  const b = await login(process.env.USUARIO_B || 'ana@otraempresa.com', process.env.CLAVE_B || 'Valia123!');
  const usuarioA = (await pedir('/api/auth/me', { cookie: a })).datos?.usuario;
  const emailA = process.env.USUARIO_A || 'carlos@tecnologiaistmena.com';
  const emailB = process.env.USUARIO_B || 'ana@otraempresa.com';
  const uos = (await pool.query(`SELECT u.email, uo.id, uo.organizacion_id FROM valia.usuario_organizacion uo
    JOIN valia.usuarios u ON u.id=uo.usuario_id
    WHERE LOWER(u.email) IN (LOWER($1),LOWER($2)) AND uo.estado='ACTIVA'`, [emailA, emailB])).rows;
  const ua = uos.filter(u => u.email.toLowerCase() === emailA.toLowerCase());
  const ub = uos.filter(u => u.email.toLowerCase() === emailB.toLowerCase());
  if (ua.length !== 1 || ub.length !== 1 || ua[0].organizacion_id === ub[0].organizacion_id) {
    throw new Error('Se necesitan dos usuarios de prueba con una organización activa distinta cada uno.');
  }
  // Fixture directo: se evalúan permisos de endpoints, no la carga/extracción.
  const original = Buffer.from('fixture sintético de seguridad Sprint 6\n');
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, original, { flag: 'wx' });
  const emp = { tipoDocumento: 'Cédula', numeroDocumento: '8-123-4567', numeroSeguroSocial: '81234567', nombre: 'JUAN', apellido: 'PEREZ', sueldo: 1000 };
  const monetarios = ['horasExtras','impuestoSobreRenta','decimoTercerMes','vacaciones','comisiones','bonificaciones','combustible','dieta','salarioEnEspecie','viaticos','gastoRepresentacion','impuestoSobreRentaGastoRepresentacion','decimoTercerMesGastoRepresentacion','primasProduccion','dividendo','participacionBeneficioIngresos','gratificacionAguinaldo','preaviso','indemnizacion'];
  for (const c of monetarios) emp[c] = 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO valia.planillas
      (id,organizacion_id,cargada_por_usuario_organizacion_id,estado_id,nombre_archivo_original,formato,hash_original,ruta_archivo,estado_integridad)
      VALUES ($1,$2,$3,(SELECT id FROM valia.estados_planilla WHERE codigo='PENDIENTE'),$4,'csv',$5,$6,'VERIFICADA')`,
    [id,ua[0].organizacion_id,ua[0].id,nombre,createHash('sha256').update(original).digest('hex'),ruta]);
    await client.query(`INSERT INTO valia.registros_planilla (planilla_id,numero_fila,datos_normalizados,estado_validacion)
      VALUES ($1,2,$2,'VALIDO')`, [id,JSON.stringify(emp)]);
    await client.query(`INSERT INTO valia.eventos_planilla
      (planilla_id,organizacion_id,usuario_organizacion_id,tipo_actor,tipo_evento,descripcion)
      VALUES ($1,$2,$3,'USUARIO','PRUEBA_SEGURIDAD_S6','Fixture sintético para probar aislamiento HTTP.')`,
    [id,ua[0].organizacion_id,ua[0].id]);
    await client.query('COMMIT'); creado = true;
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }

  const url = `/api/planillas/${id}`;
  let r = await pedir(`${url}/eventos`, { cookie: a });
  registrar('T-01','Dueño consulta eventos','200 y evento sintético',r.status,
    r.status === 200 && r.datos?.eventos?.some(e=>e.tipo_evento==='PRUEBA_SEGURIDAD_S6'));
  registrar('T-02','Evento identifica al actor','USUARIO y nombre del dueño',r.datos?.eventos?.[0]?.tipo_actor,
    r.datos?.eventos?.[0]?.tipo_actor==='USUARIO' && `${r.datos.eventos[0].usuario_nombres} ${r.datos.eventos[0].usuario_apellidos}`.trim()===usuarioA?.nombre);
  for (const [codigo,caso,cookie] of [
    ['A-01','Eventos sin sesión',undefined],
    ['A-02','Eventos con token inventado','valia_sid='+'0'.repeat(64)],
    ['A-03','Eventos con cookie manipulada',a.replace(/=(.)/,(_,c)=>'='+(c==='a'?'b':'a'))],
  ]) {
    r = await pedir(`${url}/eventos`,{cookie});
    registrar(codigo,caso,'401 sin fuga',r.status,r.status===401 && !fugas.test(r.texto));
  }
  let n=4;
  for(const [caso,method,sufijo,json] of [
    ['Otra organización consulta eventos','GET','/eventos'],
    ['Otra organización consulta detalle','GET',''],
    ['Otra organización descarga','GET','/descargar'],
    ['Otra organización edita','PATCH','/empleados/0',{campo:'nombre',valor:'INTRUSO'}],
    ['Otra organización revalida','POST','/marcar-corregida'],
    ['Otra organización elimina','DELETE',''],
  ]) {
    r=await pedir(url+sufijo,{cookie:b,method,json});
    registrar(`A-${String(n++).padStart(2,'0')}`,caso,'404 sin fuga',r.status,r.status===404 && !fugas.test(r.texto) && !r.texto.includes('JUAN'));
  }
  r=await pedir('/api/planillas',{cookie:b});
  registrar('A-10','Historial ajeno no contiene el fixture','200 sin fixture',r.status,r.status===200 && !r.texto.includes(id));
  r=await pedir(url,{cookie:a});
  registrar('A-11','Dueño conserva el registro tras ataques','200 y JUAN',r.status,r.status===200 && r.datos?.planilla?.empleados?.[0]?.nombre==='JUAN');
  r=await pedir(url+'/eventos',{cookie:a});
  registrar('T-03','Ataques no crean eventos de modificación','sin CAMPO_CORREGIDO/PLANILLA_CORREGIDA/ARCHIVO_DESCARGADO',r.status,
    r.status===200 && !r.datos.eventos.some(e=>['CAMPO_CORREGIDO','PLANILLA_CORREGIDA','ARCHIVO_DESCARGADO'].includes(e.tipo_evento)));
  let p=1;
  for(const valor of ['abc',"1' OR '1'='1",'..%2F..%2Fpackage',randomUUID()]) {
    r=await pedir(`/api/planillas/${valor.includes('%')?valor:encodeURIComponent(valor)}/eventos`,{cookie:a});
    registrar(`P-${String(p++).padStart(2,'0')}`,'ID manipulado/inexistente en eventos','404 sin fuga',r.status,r.status===404 && !fugas.test(r.texto));
  }
  for(const method of ['POST','PATCH','DELETE']) {
    r=await pedir(url+'/eventos',{cookie:a,method,json:{tipo_evento:'EVENTO_FALSO',descripcion:'MANIPULADO'}});
    registrar(`T-${method}`,'No existe escritura HTTP de bitácora con '+method,'404',r.status,r.status===404);
  }
  r=await pedir(url+'/eventos',{cookie:a});
  registrar('T-04','Bitácora no incorpora evento inventado','sin EVENTO_FALSO',r.status,r.status===200 && !r.texto.includes('EVENTO_FALSO'));
  r=await pedir(url+'/empleados/0',{cookie:a,method:'PATCH',raw:'{malformado'});
  registrar('E-01','JSON malformado en edición','400 sin fuga',r.status,r.status===400 && !fugas.test(r.texto));
  // Rechazo temprano: cada ataque debe dejar tanto datos como eventos intactos.
  let s=1;
  for (const [campo,valor] of [
    ['nombre','<script>alert(1)</script>'],
    ['apellido','<img src=x onerror=alert(1)>'],
    ['nombre','=HYPERLINK("https://example.invalid")'],
    ['nombre',"PEREZ'; DROP TABLE valia.planillas;--"],
    ['sueldo','1000; rm -rf /'],
    ['numeroSeguroSocial','123<script>'],
    ['tipoDocumento','<script>'],
    ['numeroDocumento','=cmd|calc'],
    ['nombre',{invalido:true}],
    ['__proto__','manipulado'],
    ['nombre','A'.repeat(256)],
    ['nombre','JUAN\u0000PEREZ'],
    ['sueldo',-1],
    ['sueldo','1e309'],
  ]) {
    const antes=(await pool.query('SELECT datos_normalizados FROM valia.registros_planilla WHERE planilla_id=$1',[id])).rows;
    const eventosAntes=(await pool.query('SELECT COUNT(*)::int AS n FROM valia.eventos_planilla WHERE planilla_id=$1',[id])).rows[0].n;
    r=await pedir(url+'/empleados/0',{cookie:a,method:'PATCH',json:{campo,valor}});
    const despues=(await pool.query('SELECT datos_normalizados FROM valia.registros_planilla WHERE planilla_id=$1',[id])).rows;
    const eventosDespues=(await pool.query('SELECT COUNT(*)::int AS n FROM valia.eventos_planilla WHERE planilla_id=$1',[id])).rows[0].n;
    registrar(`S-${String(s++).padStart(2,'0')}`,'Entrada inválida en '+campo,'400 sin cambios ni evento',r.status,
      r.status===400 && !fugas.test(r.texto) && JSON.stringify(antes)===JSON.stringify(despues) && eventosAntes===eventosDespues);
  }
  for (const [codigo,campo,valor] of [
    ['S-15','nombre','JOSÉ ÑÁÑEZ'],['S-16','apellido',"O'NEILL"],['S-17','apellido','PÉREZ-GÓMEZ'],
  ]) {
    r=await pedir(url+'/empleados/0',{cookie:a,method:'PATCH',json:{campo,valor}});
    registrar(codigo,'Conserva nombre legítimo: '+valor,'200 y valor exacto',r.status,
      r.status===200 && r.datos?.planilla?.empleados?.[0]?.[campo]===valor);
  }
  const permisos=(await pool.query(`SELECT
    has_table_privilege(current_user,'valia.eventos_planilla','UPDATE') AS modificar,
    has_table_privilege(current_user,'valia.eventos_planilla','DELETE') AS borrar,
    has_table_privilege(current_user,'valia.eventos_planilla','TRUNCATE') AS vaciar`)).rows[0];
  registrar('D-01','Permisos SQL de bitácora','sin UPDATE, DELETE ni TRUNCATE',JSON.stringify(permisos),
    !permisos.modificar && !permisos.borrar && !permisos.vaciar);
  // Operaciones reales, con SAVEPOINT y ROLLBACK: ninguna modificación se conserva.
  const auditor = await pool.connect();
  try {
    await auditor.query('BEGIN');
    for (const [codigo,operacion,sql,parametros] of [
      ['D-02','UPDATE',"UPDATE valia.eventos_planilla SET descripcion='MANIPULADO' WHERE planilla_id=$1 AND tipo_evento='PRUEBA_SEGURIDAD_S6'",[id]],
      ['D-03','DELETE',"DELETE FROM valia.eventos_planilla WHERE planilla_id=$1 AND tipo_evento='PRUEBA_SEGURIDAD_S6'",[id]],
      ['D-04','TRUNCATE','TRUNCATE TABLE valia.eventos_planilla',[]],
    ]) {
      await auditor.query('SAVEPOINT ataque');
      let bloqueada=false, obtenido='permitido (revertido)';
      try {
        await auditor.query("SET LOCAL lock_timeout='2s'");
        await auditor.query(sql,parametros);
      } catch (e) {
        bloqueada=e.code==='42501' || (operacion==='UPDATE' && e.code==='P0001' && e.message==='Los eventos de auditoría no pueden ser modificados.');
        obtenido=bloqueada ? `bloqueado (${e.code})` : `error inesperado (${e.code})`;
      } finally { await auditor.query('ROLLBACK TO SAVEPOINT ataque'); }
      registrar(codigo,'Operación directa de bitácora: '+operacion,'bloqueada',obtenido,bloqueada);
    }
  } finally { await auditor.query('ROLLBACK'); auditor.release(); }

  // Integridad sobre el original sintético, sin alterar archivos de otras planillas.
  r=await pedir(url,{cookie:a});
  registrar('I-01','Original intacto','VERIFICADA',r.datos?.planilla?.integridad?.estado,
    r.status===200 && r.datos?.planilla?.integridad?.estado==='VERIFICADA');
  const respaldo=readFileSync(ruta);
  try {
    writeFileSync(ruta,Buffer.concat([respaldo,Buffer.from(' ')]));
    r=await pedir(url,{cookie:a});
    registrar('I-02','Un byte alterado se detecta','ALTERADA',r.datos?.planilla?.integridad?.estado,
      r.status===200 && r.datos?.planilla?.integridad?.estado==='ALTERADA');
    for(const [codigo,method,sufijo,json] of [
      ['I-03','GET','/descargar'],['I-04','PATCH','/empleados/0',{campo:'nombre',valor:'PEDRO'}],
      ['I-05','POST','/marcar-corregida'],
    ]) {
      r=await pedir(url+sufijo,{cookie:a,method,json});
      registrar(codigo,'Integridad bloquea '+method+' '+sufijo,'409 INTEGRIDAD_ALTERADA',r.status,
        r.status===409 && r.datos?.codigo==='INTEGRIDAD_ALTERADA' && !fugas.test(r.texto));
    }
    r=await pedir(url+'/eventos',{cookie:a});
    registrar('I-06','Alteración queda en la bitácora','INTEGRIDAD_ALTERADA',r.status,
      r.status===200 && r.datos?.eventos?.some(e=>e.tipo_evento==='INTEGRIDAD_ALTERADA'));
  } finally { writeFileSync(ruta,respaldo); }
  r=await pedir(url,{cookie:a});
  registrar('I-07','Original restaurado','VERIFICADA',r.datos?.planilla?.integridad?.estado,
    r.status===200 && r.datos?.planilla?.integridad?.estado==='VERIFICADA');
}
try {
  await principal();
} catch (e) {
  registrar('PRECONDICION','Ejecución completa','sin interrupciones',e.code || e.name,false);
  console.error('Ejecución interrumpida; revisar servidor, usuarios de prueba y conexión local.');
  process.exitCode=1;
} finally {
  let limpieza=true;
  try { if(creado) await pool.query('DELETE FROM valia.planillas WHERE id=$1',[id]); }
  catch { limpieza=false; console.error('No se pudo retirar el fixture de BD: '+id); process.exitCode=1; }
  try { unlinkSync(ruta); } catch(e) { if(e.code!=='ENOENT'){limpieza=false;process.exitCode=1;} }
  for(const cookie of cookies) {
    try { await pedir('/api/auth/logout',{cookie,method:'POST'}); } catch { limpieza=false; process.exitCode=1; }
  }
  await pool.end();
  const passed=resultados.filter(x=>x.resultado==='PASSED').length;
  const reporte={fecha:new Date().toISOString(),base:BASE,alcance:'Accesos HTTP, trazabilidad, payloads, integridad y permisos/operaciones SQL sobre fixture sintético; operaciones SQL revertidas. No cubre carga/extracción ni todos los casos S5.',total:resultados.length,passed,limpieza,resultados};
  writeFileSync('pruebas-seguridad/resultados-sprint6.json',JSON.stringify(reporte,null,2)+'\n');
  writeFileSync('pruebas-seguridad/resultados-sprint6.md',[
    '# Seguridad Sprint 6 - Acceso y trazabilidad','',reporte.alcance,'',`Fecha UTC: ${reporte.fecha}`,
    `Resultado: ${passed}/${resultados.length} PASSED. Limpieza: ${limpieza?'OK':'REVISAR'}.`,'',
    '| ID | Caso | Esperado | Obtenido | Resultado |','|---|---|---|---|---|',
    ...resultados.map(x=>`| ${x.id} | ${x.caso} | ${x.esperado} | ${x.obtenido} | ${x.resultado} |`),'',
  ].join('\n'));
  console.log(`\nResultado: ${passed}/${resultados.length} PASSED. Limpieza: ${limpieza?'OK':'REVISAR'}.`);
  if(passed!==resultados.length) process.exitCode=1;
}
