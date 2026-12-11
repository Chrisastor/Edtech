import React from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  GraduationCap,
  Users,
  ShieldCheck,
  Smartphone,
  Sparkles,
  ArrowRight,
  LogOut,
  LayoutDashboard,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { USE_MOCK } from '../services/api';

export default function HomePage() {
  const { session, logout } = useAuth();

  const esDocenteOUTP =
    session?.rol_activo === 'COORDINADOR_UTP' ||
    session?.rol_activo === 'DOCENTE' ||
    session?.rol_activo === 'DOCENTE_UTP';

  const destinoPanel = esDocenteOUTP ? '/dashboard' : '/aula';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white flex flex-col">
      {/* Barra superior */}
      <header className="border-b border-white/10 bg-slate-950/40 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 shadow-lg shadow-indigo-600/30">
              <BookOpen className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight text-white">
                EdTech IA — Portal Web
              </h1>
              <p className="text-xs text-indigo-200/80">
                Currículum 1° a 6° Básico · Chile
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`hidden sm:inline-flex items-center rounded-full px-3 py-1 text-[11px] font-bold tracking-wide ${
                USE_MOCK
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                  : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
              }`}
            >
              {USE_MOCK ? 'MODO DEMO (MOCK)' : 'API REAL'}
            </span>

            {session ? (
              <div className="flex items-center gap-2">
                <Link
                  to={destinoPanel}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition shadow-md"
                >
                  <LayoutDashboard className="h-4 w-4" />
                  {esDocenteOUTP ? 'Ir a mi Panel' : 'Ir a mi Aula'}
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-rose-600/80 hover:border-rose-500 transition"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Salir
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition shadow-md"
              >
                Iniciar Sesión
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Hero principal */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-12">
        <div className="max-w-3xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3.5 py-1 text-xs font-semibold text-indigo-200">
            <Sparkles className="h-3.5 w-3.5 text-indigo-300" />
            Plataforma Multiplataforma · Portal Web + App Móvil Offline-First
          </div>

          <h2 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl leading-tight">
            Tutoría Socrática Contextualizada a las Guías de cada Profesor
          </h2>

          <p className="text-base leading-relaxed text-slate-300">
            Acompañamiento educativo con Inteligencia Artificial para estudiantes de{' '}
            <strong className="text-white">1° a 6° Básico</strong> y sus familias.
            Responde exclusivamente con el material curricular validado por el docente,
            entregando pistas paso a paso sin hacerle la tarea al niño.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {session ? (
              <Link
                to={destinoPanel}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 hover:bg-indigo-500 transition"
              >
                Continuar como {session.nombre_visible} ({session.rol_activo})
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 hover:bg-indigo-500 transition"
                >
                  Ingresar al Portal / Aula
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <Link
                  to="/login?modo=register"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-6 py-3.5 text-sm font-semibold text-white hover:bg-white/10 transition"
                >
                  Registrar Familia
                </Link>
              </>
            )}
          </div>
        </div>

        {/* Tarjetas por perfil */}
        <section className="mt-14 grid grid-cols-1 gap-5 md:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm">
            <div className="mb-3 inline-flex rounded-xl bg-indigo-500/20 p-2.5 text-indigo-300">
              <Sparkles className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-white">
              Estudiantes (1° a 6° Básico)
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Pistas socráticas y preguntas reflexivas basadas en las guías PDF de su
              curso, protegiendo su identidad mediante alias infantil.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm">
            <div className="mb-3 inline-flex rounded-xl bg-emerald-500/20 p-2.5 text-emerald-300">
              <Users className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-white">
              Apoderados ("Ayúdame a Ayudar")
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Pautas didácticas en 3 pasos (concepto clave, analogía cotidiana y
              preguntas guía) vinculadas con código familiar de 4 dígitos.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm">
            <div className="mb-3 inline-flex rounded-xl bg-amber-500/20 p-2.5 text-amber-300">
              <GraduationCap className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-white">
              Docentes y Coordinación UTP
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Gestión de cursos, carga de guías PDF con Objetivos de Aprendizaje (OA)
              y analítica anónima KPI-03 por curso.
            </p>
          </div>
        </section>

        {/* Pilares técnicos y de seguridad */}
        <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/40 p-4">
            <ShieldCheck className="h-5 w-5 shrink-0 text-indigo-400 mt-0.5" />
            <div className="text-xs text-slate-300">
              <strong className="text-white block mb-0.5">
                Contención Pedagógica y Privacidad por Diseño (Ley 21.719)
              </strong>
              Filtros deterministas contra copia directa y prompt injection, con
              métricas agregadas anonimizadas sin vigilancia individual del menor.
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/40 p-4">
            <Smartphone className="h-5 w-5 shrink-0 text-emerald-400 mt-0.5" />
            <div className="text-xs text-slate-300">
              <strong className="text-white block mb-0.5">
                Continuidad Web + App Móvil Offline-First
              </strong>
              Usa el Aula Digital desde cualquier computador o sincroniza guías en
              SQLite para estudiar en el celular incluso sin conexión a internet.
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}