import { AfterViewInit, Component, ElementRef, Input, NgZone, OnDestroy, ViewChild, inject } from '@angular/core';

interface Astro { x: number; y: number; r: number; fase: number; vel: number; oro: boolean; }
interface Fugaz { x: number; y: number; vx: number; vy: number; vida: number; }

// Cielo estrellado: estrellas que titilan y, de vez en cuando, una estrella fugaz (canvas: ligero en un proyector)
@Component({
  selector: 'nv-cielo',
  standalone: true,
  template: `<canvas #lienzo></canvas>`,
  styles: [`:host { position: absolute; inset: 0; pointer-events: none; z-index: 1; } canvas { width: 100%; height: 100%; display: block; }`],
})
export class CieloComponent implements AfterViewInit, OnDestroy {
  // Estrellas por cada millón de píxeles: así se ve igual de lleno en cualquier pantalla
  @Input() densidad = 170;
  @ViewChild('lienzo', { static: true }) lienzo!: ElementRef<HTMLCanvasElement>;
  private zone = inject(NgZone);
  private astros: Astro[] = [];
  private fugaces: Fugaz[] = [];
  private frame = 0;
  private observador?: ResizeObserver;

  ngAfterViewInit() {
    const canvas = this.lienzo.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const w = () => canvas.clientWidth;
    const h = () => canvas.clientHeight;

    const ajustar = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w() * dpr;
      canvas.height = h() * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const total = Math.round(w() * h() / 1e6 * this.densidad);
      this.astros = Array.from({ length: total }, () => ({
        x: Math.random() * w(),
        y: Math.random() * h(),
        r: Math.random() ** 3 * 1.9 + .45,
        fase: Math.random() * Math.PI * 2,
        vel: .6 + Math.random() * 1.6,
        oro: Math.random() < .18,
      }));
    };
    ajustar();
    this.observador = new ResizeObserver(ajustar);
    this.observador.observe(canvas);

    let siguiente = performance.now() + 2500;
    const dibujar = (t: number) => {
      ctx.clearRect(0, 0, w(), h());
      for (const a of this.astros) {
        const brillo = reducir ? .8 : .45 + Math.sin(t / 1000 * a.vel + a.fase) * .4;
        ctx.globalAlpha = Math.max(.08, brillo);
        ctx.fillStyle = a.oro ? '#ffe7a8' : '#ffffff';
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fill();
        // Las más grandes llevan un destello en cruz
        if (a.r > 1.5) {
          ctx.globalAlpha *= .55;
          ctx.fillRect(a.x - a.r * 3.2, a.y - .4, a.r * 6.4, .8);
          ctx.fillRect(a.x - .4, a.y - a.r * 3.2, .8, a.r * 6.4);
        }
      }
      if (!reducir && t > siguiente) {
        const angulo = Math.PI * (.12 + Math.random() * .12);
        const v = 9 + Math.random() * 5;
        this.fugaces.push({ x: Math.random() * w() * .8, y: Math.random() * h() * .35, vx: Math.cos(angulo) * v, vy: Math.sin(angulo) * v, vida: 1 });
        siguiente = t + 4000 + Math.random() * 6000;
      }
      for (const f of this.fugaces) {
        f.x += f.vx; f.y += f.vy; f.vida -= .014;
        const g = ctx.createLinearGradient(f.x, f.y, f.x - f.vx * 16, f.y - f.vy * 16);
        g.addColorStop(0, `rgba(255, 244, 214, ${f.vida})`);
        g.addColorStop(1, 'rgba(255, 244, 214, 0)');
        ctx.globalAlpha = 1;
        ctx.strokeStyle = g;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(f.x, f.y);
        ctx.lineTo(f.x - f.vx * 16, f.y - f.vy * 16);
        ctx.stroke();
      }
      this.fugaces = this.fugaces.filter(f => f.vida > 0);
      ctx.globalAlpha = 1;
      if (!reducir) this.frame = requestAnimationFrame(dibujar);
    };
    this.zone.runOutsideAngular(() => { this.frame = requestAnimationFrame(dibujar); });
  }

  ngOnDestroy() {
    cancelAnimationFrame(this.frame);
    this.observador?.disconnect();
  }
}
