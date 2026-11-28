import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GUEST_USER } from '../fixtures/mockData';
import { AuthResult } from '../models/resultado-autenticacion';
import { Role, User } from '../models/user';
import { supabase } from '../supabase/client';
import { isNetworkError, withRetry, withTimeout } from '../supabase/async';
import { classifyError } from '../supabase/servererrors';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authError: string;
  /** true si hay una sesión guardada aunque el perfil todavía no se pudo cargar. */
  hasSession: boolean;
  /** true si el perfil no cargó por falta de internet (no por sesión inválida). */
  offline: boolean;
  login: (email: string, password: string) => Promise<AuthResult>;
  register: (
    name: string,
    email: string,
    password: string,
    username?: string,
  ) => Promise<AuthResult>;
  loginAsGuest: () => void;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const MISSING_CONFIG =
  'Falta configurar Supabase. Revisa EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_ANON_KEY en panencel/.env.local.';

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// Dónde se guarda en el teléfono el último perfil cargado, para poder abrir
// la app sin internet (por ejemplo, para mostrar el QR en la panadería).
const profileKey = (userId: string) => `panencel:perfil:${userId}`;

/** Lee el perfil guardado de ese usuario, o null si no hay. */
async function readCachedProfile(userId: string): Promise<User | null> {
  try {
    const raw = await AsyncStorage.getItem(profileKey(userId));
    const saved = raw ? (JSON.parse(raw) as User) : null;
    return saved && saved.id === userId ? saved : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(!supabase);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [profileVersion, setProfileVersion] = useState(0);
  const [offline, setOffline] = useState(false);
  const [authError, setAuthError] = useState(supabase ? '' : MISSING_CONFIG);

  // Solo interesan el id y el correo: así renovar el token (que crea un
  // objeto de sesión nuevo) no vuelve a descargar el perfil.
  const sessionUserId = session?.user.id ?? null;
  const sessionEmail = session?.user.email ?? '';

  // Copia del usuario para leerlo dentro de callbacks sin recrearlos.
  const userRef = useRef<User | null>(null);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // Vuelve a pedir el perfil (botón "Reintentar" o después de editarlo).
  // Solo muestra "Cargando sesión" si todavía no había un usuario cargado.
  const refreshProfile = useCallback(async () => {
    setOffline(false);
    setAuthError('');
    if (!userRef.current) setLoading(true);
    setProfileVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let mounted = true;
    let receivedAuthEvent = false;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      receivedAuthEvent = true;
      if (!mounted) return;
      setSession(nextSession);
      setSessionLoaded(true);
      // Renovar el token no debe mostrar la pantalla de "Cargando sesión".
      if (event === 'TOKEN_REFRESHED') return;
      setAuthError('');
      setLoading(Boolean(nextSession));
      if (!nextSession) {
        setUser(null);
        setOffline(false);
      }
    });

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          setAuthError(classifyError(error).message);
          setSessionLoaded(true);
          setLoading(false);
          return;
        }
        if (!receivedAuthEvent) {
          setSession(data.session);
          if (!data.session) {
            setUser(null);
            setLoading(false);
          }
        }
        setSessionLoaded(true);
      })
      .catch((cause: unknown) => {
        if (!mounted) return;
        setAuthError(classifyError(cause).message);
        setSessionLoaded(true);
        setLoading(false);
      });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!sessionLoaded || !sessionUserId || !supabase) return;
    const client = supabase;

    let active = true;
    void (async () => {
      try {
        // Reintenta ante cortes cortos; si la red sigue caída, avisa como
        // "sin conexión" en vez de mandar al usuario al login.
        const data = await withRetry(
          async () => {
            const { data: row, error } = await client
              .from('profiles')
              .select('id, full_name, role, username')
              .eq('id', sessionUserId)
              .single();
            if (error) throw error;
            return row;
          },
          { label: 'cargar perfil', timeoutMs: 10000 },
        );
        if (!active) return;

        const role: Role = data.role === 'admin' ? 'admin' : 'cliente';
        const loaded: User = {
          id: data.id,
          name: data.full_name,
          email: sessionEmail,
          role,
          username: data.username,
        };
        setUser(loaded);
        // Se guarda para poder abrir la app la próxima vez aunque no haya red.
        void AsyncStorage.setItem(profileKey(loaded.id), JSON.stringify(loaded)).catch(() => undefined);
        setOffline(false);
        setAuthError('');
        setLoading(false);
      } catch (cause) {
        if (!active) return;
        const network = isNetworkError(cause);
        setOffline(network);
        setAuthError(
          network
            ? 'No hay conexión a internet. Tu sesión sigue guardada; reintenta cuando vuelva la señal.'
            : `No se pudo cargar tu perfil. ${classifyError(cause).message}`,
        );
        if (!network) {
          setUser(null);
          setLoading(false);
          return;
        }
        // Sin red: si hay un perfil guardado de esta sesión, se entra con él
        // (la app funciona con los datos guardados, como el QR del pedido).
        const cached = userRef.current ?? (await readCachedProfile(sessionUserId));
        if (!active) return;
        if (cached) setUser(cached);
        setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [sessionLoaded, sessionUserId, sessionEmail, profileVersion]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      authError,
      hasSession: Boolean(sessionUserId),
      offline,
      login: async (email, password) => {
        if (!supabase) return { ok: false, message: MISSING_CONFIG };
        const client = supabase;
        try {
          // Se reintenta solo si falla la red; contraseña incorrecta no se reintenta.
          await withRetry(
            async () => {
              const { error } = await client.auth.signInWithPassword({
                email: email.trim(),
                password,
              });
              if (error) throw error;
            },
            { label: 'iniciar sesión', timeoutMs: 15000 },
          );
        } catch (cause) {
          return { ok: false, message: classifyError(cause).message };
        }
        setAuthError('');
        return { ok: true };
      },
      register: async (name, email, password, username) => {
        if (!supabase) return { ok: false, message: MISSING_CONFIG };
        const client = supabase;
        try {
          // Un solo intento: repetir un registro daría "ya existe la cuenta".
          const { data, error } = await withTimeout(
            client.auth.signUp({
              email: email.trim(),
              password,
              options: {
                data: {
                  full_name: name.trim(),
                  username: username?.trim() || null,
                },
              },
            }),
            20000,
            'crear cuenta',
          );
          if (error) throw error;
          return {
            ok: true,
            message: data.session
              ? 'Tu cuenta se creó correctamente.'
              : 'Cuenta creada. Revisa tu correo para confirmarla y después inicia sesión.',
          };
        } catch (cause) {
          return { ok: false, message: classifyError(cause).message };
        }
      },
      loginAsGuest: () => {
        setAuthError('');
        setUser(GUEST_USER);
      },
      logout: async () => {
        if (user?.role === 'invitado') {
          setUser(null);
          return;
        }
        if (!supabase) throw new Error('La configuración de Supabase no está disponible.');
        try {
          const { error } = await withTimeout(supabase.auth.signOut(), 8000, 'cerrar sesión');
          if (error) throw error;
        } catch {
          // Sin internet no se puede avisar al servidor: se cierra la sesión
          // solo en este teléfono para que el usuario no quede atrapado.
          await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        }
        if (user) void AsyncStorage.removeItem(profileKey(user.id)).catch(() => undefined);
        setUser(null);
        setOffline(false);
        setAuthError('');
      },
      refreshProfile,
    }),
    [authError, loading, user, offline, sessionUserId, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
