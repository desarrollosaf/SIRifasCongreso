import path from 'path';
import AdmZip from 'adm-zip';
import { EXTENSIONES_FOTO } from './fotos';

export interface Imagen { nombre: string; contenido: Buffer }

const decodificar = (s: string) => s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const atributo = (etiqueta: string, nombre: string) => new RegExp(`\\b${nombre}="([^"]*)"`).exec(etiqueta)?.[1];

// Lee las tablas de un Word (.docx): los renglones como texto y la imagen que trae cada uno
export const leerWord = (buffer: Buffer): { filas: string[][]; imagenes: (Imagen | null)[] } => {
    let zip: AdmZip;
    try { zip = new AdmZip(buffer); } catch { throw new Error('No se pudo abrir el Word'); }
    const xml = zip.getEntry('word/document.xml')?.getData().toString('utf8');
    if (!xml) throw new Error('El archivo no es un Word válido (.docx)');

    const destinos = new Map<string, string>();
    const relaciones = zip.getEntry('word/_rels/document.xml.rels')?.getData().toString('utf8') || '';
    for (const r of relaciones.match(/<Relationship\s[^>]*>/g) || []) {
        const id = atributo(r, 'Id'), destino = atributo(r, 'Target');
        if (id && destino) destinos.set(id, decodificar(destino).replace(/^\/?(word\/)?/, 'word/'));
    }

    const filas: string[][] = [];
    const imagenes: (Imagen | null)[] = [];
    for (const tabla of xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) || []) {
        for (const fila of tabla.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []) {
            const celdas: string[] = [];
            for (const celda of fila.match(/<w:tc[ >][\s\S]*?<\/w:tc>/g) || []) {
                const texto = celda.replace(/<\/w:p>|<w:br[^>]*>|<w:tab\/>/g, '<w:t> </w:t>');
                celdas.push(decodificar([...texto.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(m => m[1]).join('')).replace(/\s+/g, ' ').trim());
                // Celdas combinadas: se rellenan para no recorrer las columnas
                const ancho = Number(/<w:gridSpan w:val="(\d+)"/.exec(celda)?.[1] || 1);
                for (let i = 1; i < Math.min(ancho, 50); i++) celdas.push('');
            }
            // Si el renglón trae varias imágenes se usa la más grande
            const candidatas = [...fila.matchAll(/<a:blip\s[^>]*r:embed="([^"]+)"/g)]
                .map(m => destinos.get(m[1]))
                .filter((d): d is string => !!d && EXTENSIONES_FOTO.includes(path.extname(d).toLowerCase()))
                .map(d => ({ nombre: path.basename(d), contenido: zip.getEntry(d)?.getData() }))
                .filter((i): i is Imagen => !!i.contenido?.length)
                .sort((a, b) => b.contenido.length - a.contenido.length);
            filas.push(celdas);
            imagenes.push(candidatas[0] || null);
        }
    }
    if (filas.length === 0) throw new Error('El Word no trae ninguna tabla');
    return { filas, imagenes };
};
