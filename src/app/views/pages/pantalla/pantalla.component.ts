import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { enviroment } from '../../../../enviroments/enviroment';
import { SorteoEnVivoService } from '../../../service/sorteo-en-vivo.service';
import { VersionService } from '../../../service/version.service';
import { AdminApiService, PremioRef } from '../../../service/admin-api.service';
import { CieloComponent } from '../../shared/navidad/cielo.component';
import { GuirnaldaComponent } from '../../shared/navidad/guirnalda.component';
import { AvatarComponent } from '../../shared/navidad/avatar.component';
import { lanzarConfeti } from '../../shared/navidad/confeti';

interface PremioCarrusel extends PremioRef { cantidad: number; }

@Component({
  selector: 'app-pantalla',
  standalone: true,
  imports: [CieloComponent, GuirnaldaComponent, AvatarComponent],
  templateUrl: './pantalla.component.html',
  styleUrl: './pantalla.component.scss',
})
export class PantallaComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  readonly vivo = inject(SorteoEnVivoService);
  private version = inject(VersionService);
  readonly recurso = AdminApiService.recurso;

  @ViewChild('confeti', { static: true }) confeti!: ElementRef<HTMLCanvasElement>;

  premios = signal<PremioCarrusel[]>([]);
  indiceCarrusel = signal(0);
  indiceRuleta = signal(0);
  inactivo = signal(false);

  // El ganador anterior no se presentó y se está sacando otro boleto para el mismo premio
  readonly nuevoNombre = computed(() => {
    const e = this.vivo.estado();
    return e.fase === 'premio' && !!e.ganador && e.reintentoId === e.ganador.id;
  });

  readonly bokeh = Array.from({ length: 16 }, (_, i) => ({
    x: (i * 61) % 100,
    y: (i * 37) % 100,
    t: 60 + (i * 47) % 140,
    c: ['rgba(255,214,140,.45)', 'rgba(255,90,100,.35)', 'rgba(120,230,170,.25)'][i % 3],
    d: 7 + (i % 5) * 2,
    delay: -(i % 7),
  }));

  // Estrellas que cuelgan del techo (tamaños en la unidad --u de la pantalla)
  readonly colgantes = [
    { x: 8, largo: 7, s: 3.4, d: 5, delay: 0 },
    { x: 15, largo: 12, s: 2.4, d: 6, delay: -1.2 },
    { x: 21, largo: 5, s: 1.8, d: 5.5, delay: -2.4 },
    { x: 79, largo: 6, s: 1.9, d: 5.8, delay: -.8 },
    { x: 85, largo: 11, s: 2.6, d: 6.4, delay: -2 },
    { x: 92, largo: 6.5, s: 3.2, d: 5.2, delay: -.4 },
  ];

  // Grupos de estrellas en las cuatro esquinas (x/y en %, s en --u)
  readonly esquinas = [
    [3, 30, 2.6, 5], [7.5, 38, 1.4, 4], [2.5, 45, 1, 4], [10, 26, 1.1, 5],
    [96, 32, 2.4, 5], [91.5, 40, 1.3, 4], [97, 47, 1, 4], [89, 27, 1, 5],
    [4, 78, 3.6, 5], [9.5, 88, 1.8, 4], [2.5, 92, 1.2, 4], [13, 80, 1, 5], [7, 68, 1, 4],
    [95.5, 80, 3.4, 5], [90.5, 90, 1.7, 4], [97.5, 93, 1.1, 4], [87, 82, 1, 5], [93, 69, 1, 4],
  ].map(([x, y, s, puntas], i) => ({ x, y, s, puntas, d: 2.4 + (i % 5) * .7, delay: -(i % 7) * .6 }));

  private timerCarrusel?: ReturnType<typeof setInterval>;
  private timerRuleta?: ReturnType<typeof setTimeout>;
  private timerInactivo?: ReturnType<typeof setTimeout>;
  private faseAnterior = '';
  private premiosVersion?: number;
  private restantesAnterior = -1;

  constructor() {
    // Si hay una versión nueva, se recarga sola pero solo en espera (nunca a media revelación)
    effect(() => {
      if (this.version.hayNueva() && this.vivo.estado().fase === 'espera') this.version.recargar();
    });
    effect(() => {
      const estado = this.vivo.estado();
      if (estado.fase !== this.faseAnterior) {
        this.faseAnterior = estado.fase;
        if (estado.fase === 'sorteando') this.girarRuleta();
        if (estado.fase === 'premio') clearTimeout(this.timerRuleta);
        if (estado.fase === 'revelado') {
          clearTimeout(this.timerRuleta);
          setTimeout(() => lanzarConfeti(this.confeti.nativeElement), 150);
        }
      }
      if (estado.restantes !== this.restantesAnterior || estado.premiosVersion !== this.premiosVersion) {
        this.restantesAnterior = estado.restantes;
        this.premiosVersion = estado.premiosVersion;
        this.cargarPremios();
      }
    });
  }

  ngOnInit() {
    this.vivo.conectar();
    this.version.vigilar();
    this.timerCarrusel = setInterval(() => {
      const total = this.premios().length;
      if (total > 0) this.indiceCarrusel.update(i => (i + 1) % total);
    }, 3800);
    this.moverRaton();
  }

  ngOnDestroy() {
    clearInterval(this.timerCarrusel);
    clearTimeout(this.timerRuleta);
    clearTimeout(this.timerInactivo);
    this.vivo.desconectar();
  }

  private cargarPremios() {
    this.http.get<PremioCarrusel[]>(`${enviroment.endpoint}api/sorteo/premios`).subscribe({
      next: premios => this.premios.set(premios),
      error: () => {},
    });
  }

  // Las imágenes de premios pasan cada vez más lento, como una ruleta
  private girarRuleta() {
    clearTimeout(this.timerRuleta);
    let espera = 70;
    const paso = () => {
      const total = Math.max(this.premios().length, 1);
      this.indiceRuleta.update(i => (i + 1) % total);
      espera = Math.min(espera * 1.09, 520);
      if (this.vivo.estado().fase === 'sorteando') this.timerRuleta = setTimeout(paso, espera);
    };
    paso();
  }

  // Oculta el cursor y el botón de pantalla completa si no se mueve el ratón
  @HostListener('document:mousemove')
  moverRaton() {
    this.inactivo.set(false);
    clearTimeout(this.timerInactivo);
    this.timerInactivo = setTimeout(() => this.inactivo.set(true), 3000);
  }

  @HostListener('document:keydown.f')
  pantallaCompleta() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }

  // Nombre de pila calculado en el servidor (en SAF el nombre suele venir como "APELLIDOS NOMBRES")
  saludo(ganador: { nombrePila?: string | null; nombre: string | null } | null): string {
    return ganador?.nombrePila || (ganador?.nombre || '').trim().split(/\s+/)[0] || '';
  }
}
