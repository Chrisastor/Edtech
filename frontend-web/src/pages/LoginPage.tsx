import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Lock,
  Mail,
  User,
  Sparkles,
  AlertCircle,
  ShieldCheck,
  KeyRound,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiService, USE_MOCK } from '../services/api';
import { CursoOut, RolRegistroPublico } from '../types/api';

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [modo, setModo] = useState<'login' | 'register'>(
    searchParams.get('modo') === 'register' ? 'register' : 'login'
  );
  const [identificadorLogin, setIdentificadorLogin] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [nombreVisible, setNombreVisible] = useState<string>('');
  const [aliasInfantil, setAliasInfantil] = useState<string>('');
  const [rol, setRol] = useState<RolRegistroPublico>('ESTUDIANTE');

  const [cursosCatalogo, setCursosCatalogo] = useState<CursoOut[]>([]);
  const [cursoSeleccionado, setCursoSeleccionado] = useState<string>('');
  const [codigoVinculacionInput, setCodigoVinculacionInput] = useState<string>('');
  const [parentesco, setParentesco] = useState<string>('Apoderado Titular');
  const [codigoGeneradoModal, setCodigoGeneradoModal] = useState<string | null>(null);
  const [aliasRegistradoModal, setAliasRegistradoModal] = useState<string>('');

  const [cargando, setCargando] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const modoParam = searchParams.get('modo');
    if (modoParam === 'register' || modoParam === 'login') {
      setModo(modoParam);
    }
  }, [searchParams]);

  useEffect(() => {
    if (modo === 'register') {
      apiService
        .listarCursosPublicos()
        .then((lista) => setCursosCatalogo(lista))
        .catch(() => setCursosCatalogo([]));
    }
  }, [modo]);

  const redirigirPorRol = (rolActivo: string) => {
    const rolLimpio = (rolActivo || '').trim().toUpperCase();
    if (
      rolLimpio === 'COORDINADOR_UTP' ||
      rolLimpio === 'DOCENTE' ||
      rolLimpio === 'DOCENTE_UTP'
    ) {
      navigate('/dashboard', { replace: true });
    } else if (rolLimpio === 'ESTUDIANTE' || rolLimpio === 'APODERADO') {
      navigate('/aula', { replace: true });
    } else {
      navigate('/acceso-denegado', { replace: true });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCargando(true);

    try {
      if (modo === 'login') {
        const sesion = await login(identificadorLogin.trim(), password);
        redirigirPorRol(sesion.rol_activo);
        return;
      }

      const aliasLimpio = aliasInfantil.trim();
      if (rol === 'ESTUDIANTE' && aliasLimpio.length < 2) {
        throw new Error('Debes elegir un apodo o alias infantil de al menos 2 caracteres.');
      }

      if (rol === 'APODERADO' && !email.trim()) {
        throw new Error('Debes ingresar un correo electrónico válido para tu cuenta de apoderado.');
      }

      const sesion = await register({
        email_login: rol === 'APODERADO' ? email.trim().toLowerCase() : '',
        password,
        nombre_visible: nombreVisible.trim(),
        alias_infantil: rol === 'ESTUDIANTE' ? aliasLimpio : null,
        nombre_rol: rol,
        curso_id:
          rol === 'ESTUDIANTE' && cursoSeleccionado ? cursoSeleccionado : null,
        codigo_vinculacion:
          rol === 'APODERADO' && codigoVinculacionInput.trim().length === 4
            ? codigoVinculacionInput.trim()
            : null,
        parentesco: rol === 'APODERADO' ? parentesco : null,
      });

      if (sesion.rol_activo === 'ESTUDIANTE' && sesion.codigo_vinculacion) {
        setAliasRegistradoModal(sesion.alias_infantil || aliasLimpio);
        setCodigoGeneradoModal(sesion.codigo_vinculacion);
        return;
      }

      redirigirPorRol(sesion.rol_activo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        {/* Cabecera */}
        <div className="bg-indigo-600 p-6 text-white space-y-3">
          <div className="flex items-center justify-between">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-100 hover:text-white transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver al inicio
            </Link>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/20">
              {USE_MOCK ? 'MODO MOCK' : 'API REAL'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-white/15 rounded-xl">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight">EdTech IA — Portal Web</h1>
              <p className="text-xs text-indigo-100">Currículum 1° a 6° Básico · Chile</p>
            </div>
          </div>
        </div>

        {/* Tarjeta de Código Familiar generado para Estudiante */}
        {codigoGeneradoModal ? (
          <div className="p-6 space-y-5 text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                ¡Cuenta de Estudiante Creada!
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Comparte este código de 4 dígitos con tu mamá, papá o apoderado para que se
                vincule automáticamente contigo al registrarse:
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-indigo-50 border-2 border-dashed border-indigo-400">
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                Tu Código de Vinculación Familiar
              </p>
              <p className="text-4xl font-mono font-extrabold tracking-[0.35em] text-indigo-950 mt-1">
                {codigoGeneradoModal}
              </p>
            </div>
            <p className="text-[11px] text-slate-500">
              Para iniciar sesión en la web o en la app móvil usarás tu apodo{' '}
              <strong className="text-slate-700">{aliasRegistradoModal}</strong> y tu contraseña.
            </p>
            <button
              type="button"
              onClick={() => {
                setCodigoGeneradoModal(null);
                redirigirPorRol('ESTUDIANTE');
              }}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold text-sm transition"
            >
              Continuar a mi Aula
            </button>
          </div>
        ) : (
          <div className="p-6">
            {/* Selector Login / Registro */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-5">
              <button
                type="button"
                onClick={() => {
                  setModo('login');
                  setError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition ${
                  modo === 'login'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Iniciar Sesión
              </button>
              <button
                type="button"
                onClick={() => {
                  setModo('register');
                  setError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition ${
                  modo === 'register'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Registrar Familia
              </button>
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {modo === 'login' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Apodo infantil o Correo electrónico
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required
                      placeholder="Ej: Pudú Explorador o correo@colegio.cl"
                      value={identificadorLogin}
                      onChange={(e) => setIdentificadorLogin(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Estudiantes ingresan con su apodo; apoderados, docentes y UTP con su correo.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ¿Quién se registra?
                    </label>
                    <select
                      value={rol}
                      onChange={(e) => {
                        const nuevoRol = e.target.value as RolRegistroPublico;
                        setRol(nuevoRol);
                        setError(null);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="ESTUDIANTE">Estudiante (1° a 6° Básico)</option>
                      <option value="APODERADO">Apoderado / Familia</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nombre completo
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        required
                        placeholder={
                          rol === 'ESTUDIANTE' ? 'Ej: Mateo Rojas' : 'Ej: Carla Fuentes'
                        }
                        value={nombreVisible}
                        onChange={(e) => setNombreVisible(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  {rol === 'ESTUDIANTE' ? (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Apodo o alias infantil (Privacidad Ley 21.719)
                        </label>
                        <div className="relative">
                          <Sparkles className="w-4 h-4 text-amber-500 absolute left-3 top-2.5" />
                          <input
                            type="text"
                            required
                            minLength={2}
                            placeholder="Ej: Pudú Explorador"
                            value={aliasInfantil}
                            onChange={(e) => setAliasInfantil(e.target.value)}
                            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">
                          Con este apodo y tu contraseña iniciarás sesión (no necesitas correo).
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Curso y letra (opcional)
                        </label>
                        <select
                          value={cursoSeleccionado}
                          onChange={(e) => setCursoSeleccionado(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="">Aún no lo sé / Asignar más adelante</option>
                          {cursosCatalogo.map((c) => (
                            <option key={c.curso_id} value={c.curso_id}>
                              {c.nivel_basico}° Básico {c.letra_paralelo} ({c.anio_lectivo})
                            </option>
                          ))}
                        </select>
                        <p className="text-[11px] text-slate-500 mt-1">
                          Si no conoces tu letra todavía, tu profesor podrá asignarte después.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Código de vinculación del estudiante (4 dígitos)
                          </label>
                          <div className="relative">
                            <KeyRound className="w-4 h-4 text-indigo-600 absolute left-3 top-2.5" />
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="\d{4}"
                              maxLength={4}
                              placeholder="Ej: 4829 (opcional)"
                              value={codigoVinculacionInput}
                              onChange={(e) =>
                                setCodigoVinculacionInput(
                                  e.target.value.replace(/\D/g, '').slice(0, 4)
                                )
                              }
                              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Parentesco
                          </label>
                          <select
                            value={parentesco}
                            onChange={(e) => setParentesco(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="Apoderado Titular">Apoderado Titular</option>
                            <option value="Madre">Madre</option>
                            <option value="Padre">Padre</option>
                            <option value="Tutor Legal">Tutor Legal</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Correo electrónico
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                          <input
                            type="email"
                            required
                            placeholder="apoderado@familia.cl"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Contraseña
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={cargando}
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl font-semibold text-sm transition shadow-sm"
              >
                {cargando
                  ? 'Procesando...'
                  : modo === 'login'
                  ? 'Ingresar con JWT'
                  : 'Crear Cuenta'}
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-slate-200 flex items-start gap-2 text-[11px] text-slate-500">
              <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <span>
                El acceso docente y UTP se habilita únicamente por provisión institucional; las
                familias se vinculan mediante código único de 4 dígitos o respaldo docente.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}