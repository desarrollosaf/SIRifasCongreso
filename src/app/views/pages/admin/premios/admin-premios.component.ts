import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminApiService, Premio, ResultadoPremios, descargarBlob, mensajeError } from '../../../../service/admin-api.service';
import { swalNavidad, toast } from '../sorteo/admin-sorteo.component';

@Component({
  selector: 'app-admin-premios',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="adm-stats">
      <div class="adm-stat"><div class="num">{{ totales().tipos }}</div><div class="lbl">Premios activos</div></div>
      <div class="adm-stat"><div class="num">{{ totales().stock }}</div><div class="lbl">Unidades totales</div></div>
      <div class="adm-stat"><div class="num">{{ totales().disponibles }}</div><div class="lbl">Por entregar</div></div>
      <div class="adm-stat"><div class="num">{{ totales().entregados }}</div><div class="lbl">Entregados</div></div>
    </div>

    <section class="adm-card" style="margin-bottom:1.25rem">
      <div class="adm-card-titulo">
        <span>📥 Cargar regalos desde Word, Excel o CSV</span>
        <button class="nv-btn nv-btn-claro nv-btn-sm" (click)="plantilla()">⬇ Descargar plantilla</button>
      </div>
      <p class="adm-ayuda">
        Columnas: <b>Premio</b> (o Descripción), <b>Cantidad</b> e <b>Imagen</b> (opcional). Del <b>Word</b> se toman también las imágenes de la tabla.
        Si las subes aparte, se ligan si la imagen se llama igual que el premio
        o como dice la columna Imagen. Antes de guardar verás una vista previa.
      </p>
      <div class="adm-grid adm-grid-2">
        <label class="adm-campo"><span>1. Lista de regalos (.docx, .xlsx o .csv)</span>
          <input #lista class="adm-input" type="file" accept=".docx,.xlsx,.csv,.txt" (change)="elegirLista($event)" [disabled]="cargando()" />
        </label>
        <label class="adm-campo"><span>2. Imágenes (opcional: varias o un .zip)</span>
          <input #fotos class="adm-input" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.zip" (change)="elegirImagenes($event)" [disabled]="cargando()" />
        </label>
      </div>
      <div class="adm-fila" style="margin-top:.9rem">
        <select class="adm-select crece" aria-label="Qué hacer con los regalos actuales" [(ngModel)]="modo" (ngModelChange)="previa.set(null)" [disabled]="cargando()">
          <option value="agregar">Agregar a los actuales (si el nombre ya existe, actualiza su cantidad)</option>
          <option value="reemplazar">Reemplazar: dejar solo los regalos del archivo</option>
        </select>
        <button class="nv-btn nv-btn-oro" (click)="revisar()" [disabled]="!archivoLista || cargando()">{{ cargando() ? 'Procesando…' : '🔎 Vista previa' }}</button>
      </div>
      @if (errorCarga()) { <div class="adm-aviso error" style="margin:1rem 0 0">{{ errorCarga() }}</div> }

      @if (previa(); as v) {
        <div class="adm-aviso info" style="margin:1rem 0">
          <b>Así quedaría:</b> {{ v.premios.length }} regalo(s) en el archivo, {{ v.unidades }} unidades en total.
          @if (v.quitados.length) { Se quitarían {{ v.quitados.length }} de los actuales. }
          Todavía no se ha guardado nada.
        </div>
        <div class="adm-tabla-wrap" style="max-height:380px;overflow-y:auto">
          <table class="adm-tabla">
            <thead><tr><th>Premio</th><th class="num">Cantidad</th><th>Cambio</th><th>Imagen</th></tr></thead>
            <tbody>
              @for (p of v.premios; track $index) {
                <tr>
                  <td><b>{{ p.premio }}</b></td>
                  <td class="num">{{ p.cantidad }}@if (p.nota) { <br /><small>{{ p.nota }}</small> }</td>
                  <td>
                    <span class="adm-tag" [class]="p.accion === 'nuevo' ? 'entregado' : 'pendiente'">{{ p.accion }}</span>
                    @if (p.antes !== null && p.antes !== p.cantidad) { <small> antes {{ p.antes }}</small> }
                  </td>
                  <td>{{ p.imagen }}</td>
                </tr>
              }
              @for (q of v.quitados; track $index) {
                <tr style="opacity:.65">
                  <td><s>{{ q.premio }}</s></td><td class="num">—</td>
                  <td><span class="adm-tag cancelado">{{ q.accion }}</span>@if (q.accion === 'desactivado') { <small> ya tiene historial</small> }</td><td></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (v.imagenesSinUsar.length) {
          <div class="adm-aviso alerta" style="margin:1rem 0 0">Imágenes que no coinciden con ningún premio: {{ v.imagenesSinUsar.slice(0, 15).join(', ') }}{{ v.imagenesSinUsar.length > 15 ? '…' : '' }}</div>
        }
        <div class="adm-fila" style="margin-top:1rem">
          <button class="nv-btn nv-btn-verde" (click)="aplicar(lista, fotos)" [disabled]="cargando()">✅ Confirmar y cargar</button>
          <button class="nv-btn nv-btn-claro" (click)="previa.set(null)" [disabled]="cargando()">Cancelar</button>
        </div>
      }
    </section>

    <section class="adm-card">
      <div class="adm-card-titulo">
        <span>🏆 Premios</span>
        <div class="adm-fila">
          <button class="nv-btn nv-btn-claro nv-btn-sm" (click)="recalcular()" title="Corrige el stock con base en los ganadores registrados">🔄 Recalcular stock</button>
          <button class="nv-btn nv-btn-oro nv-btn-sm" (click)="nuevo()">＋ Nuevo premio</button>
        </div>
      </div>
      <p class="adm-ayuda">"Por entregar" se calcula solo: stock total − (entregados + pendientes). Si cancelas un ganador, la unidad regresa automáticamente.</p>

      <div class="adm-tabla-wrap">
        <table class="adm-tabla">
          <thead>
            <tr><th>Imagen</th><th>Premio</th><th class="num">Stock total</th><th class="num">Por entregar</th><th class="num">Entregados</th><th class="num">Pendientes</th><th>Activo</th><th></th></tr>
          </thead>
          <tbody>
            @for (p of premios(); track p.id) {
              <tr [style.opacity]="p.activo ? 1 : .5">
                <td>
                  <label style="cursor:pointer" title="Cambiar imagen">
                    @if (recurso(p.path)) { <img class="adm-thumb" [src]="recurso(p.path)" alt="" /> }
                    @else { <span class="adm-thumb" style="display:grid;place-items:center">🎁</span> }
                    <input type="file" accept="image/*" hidden (change)="subirImagen(p, $event)" />
                  </label>
                </td>
                @if (editando() === p.id) {
                  <td><input class="adm-input" [(ngModel)]="form.premio" /></td>
                  <td class="num"><input class="adm-input" type="number" min="0" style="width:96px" [(ngModel)]="form.stock_inicial" /></td>
                } @else {
                  <td><b>{{ p.premio }}</b></td>
                  <td class="num">{{ p.stock_inicial }}</td>
                }
                <td class="num"><b>{{ p.cantidad }}</b></td>
                <td class="num">{{ p.entregados }}</td>
                <td class="num">{{ p.pendientes }}</td>
                <td>
                  @if (editando() === p.id) { <input type="checkbox" [(ngModel)]="form.activo" /> }
                  @else { <span class="adm-tag" [class]="p.activo ? 'si' : 'no'">{{ p.activo ? 'Sí' : 'No' }}</span> }
                </td>
                <td>
                  <div class="acciones">
                    @if (editando() === p.id) {
                      <button class="nv-btn nv-btn-verde nv-btn-sm" (click)="guardar(p)">Guardar</button>
                      <button class="nv-btn nv-btn-claro nv-btn-sm" (click)="editando.set(null)">Cancelar</button>
                    } @else {
                      <button class="nv-btn nv-btn-claro nv-btn-sm" (click)="editar(p)">✏️</button>
                      <button class="nv-btn nv-btn-claro nv-btn-sm" (click)="eliminar(p)">🗑️</button>
                    }
                  </div>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
})
export class AdminPremiosComponent implements OnInit {
  private api = inject(AdminApiService);
  readonly recurso = AdminApiService.recurso;
  premios = signal<Premio[]>([]);
  editando = signal<number | null>(null);
  form: { premio: string; stock_inicial: number; activo: boolean } = { premio: '', stock_inicial: 0, activo: true };

  totales = signal({ tipos: 0, stock: 0, disponibles: 0, entregados: 0 });

  // Carga desde archivo
  archivoLista: File | null = null;
  imagenes: File[] = [];
  modo: 'agregar' | 'reemplazar' = 'agregar';
  cargando = signal(false);
  errorCarga = signal('');
  previa = signal<ResultadoPremios | null>(null);

  ngOnInit() { this.cargar(); }

  private cambioCarga() { this.previa.set(null); this.errorCarga.set(''); }

  elegirLista(evento: Event) { this.archivoLista = (evento.target as HTMLInputElement).files?.[0] || null; this.cambioCarga(); }

  elegirImagenes(evento: Event) { this.imagenes = Array.from((evento.target as HTMLInputElement).files || []); this.cambioCarga(); }

  revisar() { this.enviar(true, r => this.previa.set(r)); }

  async aplicar(lista: HTMLInputElement, fotos: HTMLInputElement) {
    const v = this.previa();
    if (v?.quitados.length) {
      const c = await swalNavidad.fire({
        icon: 'warning', title: '¿Reemplazar los regalos?',
        text: `Se quitarán ${v.quitados.length} de los actuales y quedarán los ${v.premios.length} del archivo. Antes se crea un respaldo.`,
        showCancelButton: true, confirmButtonText: 'Sí, reemplazar', cancelButtonText: 'Cancelar',
      });
      if (!c.isConfirmed) return;
    }
    this.enviar(false, r => {
      toast('success', `${r.premios.length} regalos cargados (${r.unidades} unidades)`);
      lista.value = fotos.value = '';
      this.archivoLista = null;
      this.imagenes = [];
      this.previa.set(null);
      this.cargar();
    });
  }

  private enviar(simular: boolean, listo: (r: ResultadoPremios) => void) {
    if (!this.archivoLista) return;
    this.cargando.set(true);
    this.errorCarga.set('');
    this.api.importarPremios(this.archivoLista, this.imagenes, this.modo, simular).subscribe({
      next: r => { this.cargando.set(false); listo(r); },
      error: e => { this.cargando.set(false); this.previa.set(null); this.errorCarga.set(mensajeError(e)); },
    });
  }

  plantilla() {
    // Con BOM para que Excel respete los acentos
    const csv = '\ufeffPremio,Cantidad,Imagen\r\nPantalla 55 pulgadas,10,pantalla.jpg\r\nViaje a Cancún,5,\r\n';
    descargarBlob(new Blob([csv], { type: 'text/csv' }), 'plantilla-regalos.csv');
  }

  cargar() {
    this.api.premios().subscribe(lista => {
      this.premios.set(lista);
      const activos = lista.filter(p => p.activo);
      this.totales.set({
        tipos: activos.length,
        stock: activos.reduce((s, p) => s + (p.stock_inicial || 0), 0),
        disponibles: activos.reduce((s, p) => s + (p.cantidad || 0), 0),
        entregados: lista.reduce((s, p) => s + p.entregados, 0),
      });
    });
  }

  editar(p: Premio) {
    this.form = { premio: p.premio || '', stock_inicial: p.stock_inicial, activo: p.activo };
    this.editando.set(p.id);
  }

  guardar(p: Premio) {
    this.api.actualizarPremio(p.id, this.form).subscribe({
      next: () => { toast('success', 'Premio actualizado'); this.editando.set(null); this.cargar(); },
      error: e => toast('error', mensajeError(e)),
    });
  }

  async nuevo() {
    const r = await swalNavidad.fire({
      title: 'Nuevo premio',
      html: `<input id="np-nombre" class="swal2-input" placeholder="Nombre del premio">
             <input id="np-stock" class="swal2-input" type="number" min="0" placeholder="Unidades">`,
      showCancelButton: true,
      confirmButtonText: 'Agregar',
      cancelButtonText: 'Cancelar',
      preConfirm: () => ({
        premio: (document.getElementById('np-nombre') as HTMLInputElement).value,
        stock_inicial: Number((document.getElementById('np-stock') as HTMLInputElement).value),
      }),
    });
    if (!r.isConfirmed) return;
    this.api.crearPremio({ ...r.value, activo: true }).subscribe({
      next: () => { toast('success', 'Premio agregado. Puedes subirle una imagen.'); this.cargar(); },
      error: e => toast('error', mensajeError(e)),
    });
  }

  async eliminar(p: Premio) {
    const r = await swalNavidad.fire({
      icon: 'warning', title: `¿Eliminar "${p.premio}"?`,
      text: 'Si ya tiene ganadores, solo se desactivará para conservar el historial.',
      showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar',
    });
    if (!r.isConfirmed) return;
    this.api.eliminarPremio(p.id).subscribe({
      next: res => { toast('info', res.msg); this.cargar(); },
      error: e => toast('error', mensajeError(e)),
    });
  }

  subirImagen(p: Premio, evento: Event) {
    const archivo = (evento.target as HTMLInputElement).files?.[0];
    if (!archivo) return;
    this.api.subirImagenPremio(p.id, archivo).subscribe({
      next: () => { toast('success', 'Imagen actualizada'); this.cargar(); },
      error: e => toast('error', mensajeError(e)),
    });
  }

  recalcular() {
    this.api.recalcularStock().subscribe({
      next: r => { toast('success', r.msg); this.cargar(); },
      error: e => toast('error', mensajeError(e)),
    });
  }
}
