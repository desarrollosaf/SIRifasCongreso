import path from 'path';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';

const csv = require('csv-parser');

export const quitarAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

const leerExcel = async (buffer: Buffer): Promise<string[][]> => {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(buffer as any);
    const hoja = libro.worksheets[0];
    if (!hoja) throw new Error('El archivo de Excel no tiene hojas');
    const filas: string[][] = [];
    hoja.eachRow({ includeEmpty: false }, fila => {
        const valores: string[] = [];
        for (let i = 1; i <= hoja.columnCount; i++) valores.push(fila.getCell(i).text ?? '');
        filas.push(valores);
    });
    return filas;
};

const leerCsv = (buffer: Buffer): Promise<string[][]> => {
    // Excel en español suele guardar el CSV en Windows-1252: si no es UTF-8 válido se lee así (para no perder Ñ y acentos)
    let texto: string;
    try { texto = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch { texto = new TextDecoder('windows-1252').decode(buffer); }
    const inicio = texto.split(/\r?\n/).slice(0, 10).join('\n');
    const separador = (inicio.match(/;/g) || []).length > (inicio.match(/,/g) || []).length ? ';' : ',';
    return new Promise((resolve, reject) => {
        const filas: string[][] = [];
        Readable.from([texto])
            .pipe(csv({ separator: separador, headers: false }))
            .on('data', (fila: Record<string, string>) => filas.push(Object.values(fila)))
            .on('end', () => resolve(filas))
            .on('error', reject);
    });
};

// Lee un Excel (primera hoja) o CSV como renglones de texto
export const leerTabla = async (buffer: Buffer, nombre: string): Promise<string[][]> => {
    const ext = path.extname(nombre).toLowerCase();
    if (!['.xlsx', '.csv', '.txt'].includes(ext)) throw new Error(`El formato ${ext || 'del archivo'} no se puede leer: guárdalo como .xlsx o .csv${ext === '.doc' ? ' (o .docx)' : ''}`);
    const filas = ext === '.xlsx' ? await leerExcel(buffer) : await leerCsv(buffer);
    if (filas.length === 0) throw new Error('El archivo está vacío');
    return filas;
};
