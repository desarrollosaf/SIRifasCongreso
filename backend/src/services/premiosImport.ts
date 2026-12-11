import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import sequelize from '../database/cuestionariosConnection';
import Regalos from '../models/regalos';
import Rifa from '../models/rifa';
import { crearRespaldo } from './backups';
import { EXTENSIONES_FOTO, PREMIOS_DIR } from './fotos';
import { quitarAcentos } from './tabla';
import { Imagen } from './word';

// imagen = nombre escrito en el archivo; imagenFila = la que venía pegada en el renglón (Word)
export interface FilaPremio { premio: string; cantidad: number; imagen: string | null; imagenFila: Imagen | null; nota: string | null }
interface Archivo { originalname: string; buffer: Buffer }

// Para comparar nombres sin importar mayúsculas, acentos ni signos
const clave = (s: string) => quitarAcentos(String(s)).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sinExtension = (s: string) => {
    const ext = path.extname(s);
    return EXTENSIONES_FOTO.includes(ext.toLowerCase()) ? s.slice(0, -ext.length) : s;
};

export const leerPremios = (tabla: string[][], imagenesFila: (Imagen | null)[] = []): FilaPremio[] => {
    // Los encabezados pueden venir después de un título
    let inicio = -1, iCantidad = -1, iImagen = -1, iPremio = -1;
    for (let r = 0; r < Math.min(tabla.length, 10) && inicio < 0; r++) {
        const enc = tabla[r].map(h => quitarAcentos(String(h ?? '').trim().toLowerCase()));
        iCantidad = enc.findIndex(h => /cantidad|stock|unidades|piezas|pzas|existencia/.test(h));
        iImagen = enc.findIndex((h, i) => i !== iCantidad && /imagen|foto|archivo/.test(h));
        const libre = (i: number) => i !== iCantidad && i !== iImagen;
        iPremio = [/premio|regalo/, /articulo|producto|nombre/, /descripcion/]
            .map(re => enc.findIndex((h, i) => libre(i) && re.test(h))).find(i => i >= 0) ?? -1;
        if (iCantidad >= 0 && iPremio >= 0) inicio = r;
    }
    if (inicio < 0) throw new Error('No encontré las columnas "Premio" y "Cantidad" en el archivo');

    const premios = new Map<string, FilaPremio>();
    const cantidades = new Map<FilaPremio, number[]>();
    const encabezado = quitarAcentos(tabla[inicio][iCantidad]).trim().toLowerCase();
    const errores: string[] = [];
    tabla.forEach((f, r) => {
        if (r <= inicio) return;
        const premio = String(f[iPremio] ?? '').replace(/\s+/g, ' ').trim();
        if (!premio || /^total(es)?:?$/i.test(premio)) return; // renglones vacíos o de totales
        const texto = String(f[iCantidad] ?? '').trim();
        if (quitarAcentos(texto).toLowerCase() === encabezado) return; // encabezado repetido en otra hoja
        const cantidad = /^\d{1,6}(\.0+)?$/.test(texto) ? Number(texto) : 0;
        if (!clave(premio) || premio.length > 255) { errores.push(`"${premio.slice(0, 40)}" (nombre no válido)`); return; }
        if (cantidad < 1) { errores.push(`"${premio}" (cantidad: ${texto || 'vacía'})`); return; }
        const imagen = iImagen >= 0 ? String(f[iImagen] ?? '').trim() || null : null;
        const previo = premios.get(clave(premio));
        const actual = previo || { premio, cantidad: 0, imagen: null, imagenFila: null, nota: null };
        if (!previo) premios.set(clave(premio), actual);
        actual.imagen ??= imagen;
        actual.imagenFila ??= imagenesFila[r] || null;
        cantidades.set(actual, [...(cantidades.get(actual) || []), cantidad]);
    });
    cantidades.forEach((lista, p) => {
        // 1, 2, 3… en renglones seguidos es la numeración de las piezas, no cantidades: cada renglón es una unidad
        const numerado = lista.length > 1 && lista.every((c, i) => c === i + 1);
        p.cantidad = numerado ? lista.length : lista.reduce((s, c) => s + c, 0);
        if (numerado) p.nota = `${lista.length} renglones numerados`;
        else if (lista.length > 1 && lista.some(c => c !== 1)) p.nota = `suma de ${lista.length} renglones: ${lista.slice(0, 8).join(' + ')}${lista.length > 8 ? '…' : ''}`;
    });
    if (errores.length) throw new Error(`Revisa estos premios, la cantidad debe ser un entero mayor a 0: ${errores.slice(0, 5).join(', ')}${errores.length > 5 ? '…' : ''}`);
    if (premios.size === 0) throw new Error('El archivo no trae ningún premio');
    return [...premios.values()];
};

// El navegador manda el nombre en UTF-8 pero multer lo lee como latin1 ("Cancún.jpg" llega dañado)
const nombreReal = (s: string) => {
    if (/[^\x00-\xff]/.test(s)) return s;
    const utf8 = Buffer.from(s, 'latin1').toString('utf8');
    return utf8.includes('�') ? s : utf8;
};

// Imágenes sueltas o dentro de un .zip
export const leerImagenes = (archivos: Archivo[]): Imagen[] => {
    const imagenes: Imagen[] = [];
    const agregar = (nombre: string, leer: () => Buffer) => {
        const base = path.basename(nombre);
        if (!base.startsWith('.') && EXTENSIONES_FOTO.includes(path.extname(base).toLowerCase())) imagenes.push({ nombre: base, contenido: leer() });
    };
    for (const a of archivos) {
        const nombre = nombreReal(a.originalname);
        if (path.extname(nombre).toLowerCase() !== '.zip') { agregar(nombre, () => a.buffer); continue; }
        try {
            new AdmZip(a.buffer).getEntries()
                .filter(e => !e.isDirectory && !e.entryName.startsWith('__MACOSX'))
                .forEach(e => agregar(e.entryName, () => e.getData()));
        } catch { throw new Error(`No se pudo abrir ${nombre}`); }
    }
    return imagenes;
};

export interface ResultadoPremios {
    premios: { premio: string; cantidad: number; accion: 'nuevo' | 'actualizado'; antes: number | null; imagen: 'nueva' | 'actual' | 'sin imagen'; nota: string | null }[];
    quitados: { premio: string; accion: 'eliminado' | 'desactivado' }[];
    imagenesSinUsar: string[];
    unidades: number;
    respaldo: string | null;
}

// Con simular = true solo calcula los cambios (vista previa), no guarda nada
export const importarPremios = async (
    filas: FilaPremio[], imagenes: Imagen[], modo: 'agregar' | 'reemplazar', simular: boolean,
): Promise<ResultadoPremios> => {
    const porNombre = new Map(imagenes.map(i => [clave(sinExtension(i.nombre)), i]));
    const respaldo = simular ? null : await crearRespaldo('pre-importacion');

    return sequelize.transaction(async (transaction) => {
        // Mismo bloqueo que usa el sorteo: nadie saca un premio a media carga
        const actuales = await Regalos.findAll({ lock: transaction.LOCK.UPDATE, transaction });
        if (modo === 'reemplazar' && await Rifa.count({ where: { estatus: 'pendiente' }, transaction })) {
            throw new Error('Hay un premio sorteado pendiente: entrégalo o cancélalo antes de reemplazar los regalos');
        }
        const historial = await Rifa.findAll({ attributes: ['id_premio', 'estatus'], transaction });
        const usados = (id: number) => historial.filter(h => h.id_premio === id && h.estatus !== 'cancelado').length;

        // Si hay nombres repetidos gana el premio activo
        const existentes = new Map<string, Regalos>();
        [...actuales].sort((a, b) => Number(a.activo) - Number(b.activo)).forEach(p => existentes.set(clave(p.premio || ''), p));

        const cortos = filas.filter(f => { const p = existentes.get(clave(f.premio)); return p && f.cantidad < usados(p.id); });
        if (cortos.length) {
            throw new Error(`Ya se sortearon más unidades que las del archivo: ${cortos.map(f => f.premio).slice(0, 5).join(', ')}`);
        }

        const usadas = new Set<Imagen>();
        const r: ResultadoPremios = { premios: [], quitados: [], imagenesSinUsar: [], unidades: 0, respaldo };
        const conservados = new Set<number>();
        for (const f of filas) {
            const previo = existentes.get(clave(f.premio));
            const imagen = (f.imagen && porNombre.get(clave(sinExtension(path.basename(f.imagen))))) || porNombre.get(clave(f.premio)) || f.imagenFila;
            if (imagen) usadas.add(imagen);
            if (previo) conservados.add(previo.id);
            r.unidades += f.cantidad;
            r.premios.push({
                premio: f.premio, cantidad: f.cantidad,
                accion: previo ? 'actualizado' : 'nuevo',
                antes: previo?.stock_inicial ?? null,
                imagen: imagen ? 'nueva' : previo?.path ? 'actual' : 'sin imagen',
                nota: f.nota,
            });
            if (simular) continue;

            const datos = { premio: f.premio, stock_inicial: f.cantidad, cantidad: f.cantidad - (previo ? usados(previo.id) : 0), activo: true };
            const guardado = previo ? await previo.update(datos, { transaction }) : await Regalos.create({ ...datos, path: null }, { transaction });
            if (imagen) {
                // La imagen anterior no se borra: los respaldos la siguen usando
                const nombre = `premio-${guardado.id}-${Date.now()}${path.extname(imagen.nombre).toLowerCase()}`;
                fs.writeFileSync(path.join(PREMIOS_DIR, nombre), imagen.contenido);
                await guardado.update({ path: `storage/premios/${nombre}` }, { transaction });
            }
        }
        r.imagenesSinUsar = imagenes.filter(i => !usadas.has(i)).map(i => i.nombre);

        if (modo === 'reemplazar') {
            for (const p of actuales.filter(x => !conservados.has(x.id))) {
                // Los que ya tienen ganadores se desactivan para no perder el historial
                const conHistorial = historial.some(h => h.id_premio === p.id);
                if (conHistorial && !p.activo) continue;
                r.quitados.push({ premio: p.premio || '', accion: conHistorial ? 'desactivado' : 'eliminado' });
                if (simular) continue;
                if (conHistorial) await p.update({ activo: false }, { transaction });
                else await p.destroy({ transaction });
            }
        }
        return r;
    });
};
