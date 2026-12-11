"""Isolated V2 session lifecycle. Never attaches to or commands hardware."""
import asyncio
import hashlib
import hmac
from time import monotonic
from uuid import uuid4
from app.core.exceptions import ConflictError, ForbiddenError, UnauthorizedError
from app.services.guest_permissions_v2 import require_configuration
from app.services.guest_recovery_v2 import require_no_guest_reservation


class GuestSimulationV2:
    def __init__(self, db, repository, admission, sessions, reservation, closer):
        self.db, self.repository = db, repository
        self.admission, self.sessions = admission, sessions
        self.reservation, self.closer = reservation, closer
        self.lock = asyncio.Lock()
        self.token_hash = None
        self.module = None
        self.demo = None

    async def open(self, vehicle, module):
        async with self.lock:
            config = await asyncio.to_thread(self.repository.configuration)
            require_configuration(config, module)
            ttl = config.get("duracion_minutos")
            if type(ttl) is not int or not 1 <= ttl <= 30:
                raise ForbiddenError("Duración de sesión inválida")
            await asyncio.to_thread(require_no_guest_reservation, self.db)
            lease, result = await asyncio.to_thread(
                self.admission.reserve, vehicle, module, ttl * 60)
            token = result["access_token"]
            self.token_hash = hashlib.sha256(token.encode()).hexdigest()
            self.module = module
            try:
                await asyncio.to_thread(self.sessions.activate, lease.owner, token, vehicle, module)
                status = await asyncio.to_thread(
                    self.sessions.validate, lease.owner, token, vehicle, module, include_permissions=True)
            except Exception:
                await self._close(lease)
                raise
            return {**status, "id_sesion": lease.owner, "access_token": token, "modulo": module,
                    "simulacion": True, "control_fisico_habilitado": False}

    def _authenticate(self, sid, token, vehicle):
        lease = self.reservation.current()
        if (not lease or lease.owner != sid or lease.vehicle_id != vehicle
                or not self.token_hash or not isinstance(token, str)
                or not hmac.compare_digest(self.token_hash, hashlib.sha256(token.encode()).hexdigest())):
            raise UnauthorizedError("Sesión temporal inválida")
        return lease

    async def status(self, sid, token, vehicle, *, touch=False, module=None):
        async with self.lock:
            return await self._validated_status(sid, token, vehicle, touch=touch, module=module)

    async def _validated_status(self, sid, token, vehicle, *, touch=False, module=None):
        lease = self._authenticate(sid, token, vehicle)
        if not self.reservation.permits(lease.generation, vehicle):
            raise UnauthorizedError("Sesión temporal expirada o finalizando")
        status = await asyncio.to_thread(
            self.sessions.validate, sid, token, vehicle, module or self.module,
            include_permissions=True, touch=touch)
        return {**status, "simulacion": True, "control_fisico_habilitado": False}

    def _demo_state(self):
        if self.demo is None:
            return {"estado": "sin_demo", "simulacion": True}
        result, steps, started = self.demo
        if result["estado"] != "en_ejecucion":
            return dict(result)
        elapsed = (monotonic() - started) * 1000
        for index, (end, move) in enumerate(steps, 1):
            if elapsed < end:
                return {**result, "indice": index, "movimiento": move,
                        "en_pausa": elapsed >= end - int(move["pausa_ms"])}
        result["estado"] = "finalizada"
        return dict(result)

    async def simulate_command(self, sid, token, vehicle, command, *, module="control"):
        async with self.lock:
            await self._validated_status(sid, token, vehicle, module=module)
            if self._demo_state()["estado"] == "en_ejecucion":
                raise ConflictError("Cancela la DEMO antes de simular un comando")
            return {"id_comando": command["id_comando"], "comando": command["nombre"],
                    "codigo": command["codigo"], "simulacion": True, "confirmacion_fisica": False}

    async def start_demo(self, sid, token, vehicle, demo_id, prepare_moves):
        async with self.lock:
            status = await self._validated_status(sid, token, vehicle, module="demos")
            if self._demo_state()["estado"] == "en_ejecucion":
                raise ConflictError("Ya hay una DEMO en ejecución")
            moves = prepare_moves(status["permisos"])
            elapsed = 0
            steps = []
            for move in moves:
                elapsed += int(move["duracion_ms"]) + int(move["pausa_ms"])
                steps.append((elapsed, move))
            if elapsed >= status["segundos_restantes"] * 1000:
                raise ConflictError("La DEMO supera el tiempo restante de la sesión")
            result = {"id_ejecucion": uuid4().hex, "id_demo": demo_id, "estado": "en_ejecucion",
                      "total_movimientos": len(steps), "simulacion": True, "confirmacion_fisica": False}
            self.demo = result, steps, monotonic()
            return self._demo_state()

    async def demo_state(self, sid, token, vehicle):
        async with self.lock:
            await self._validated_status(sid, token, vehicle, module="demos")
            return self._demo_state()

    async def cancel_demo(self, sid, token, vehicle, execution_id):
        async with self.lock:
            await self._validated_status(sid, token, vehicle, module="demos")
            result = self._demo_state()
            if result.get("id_ejecucion") != execution_id:
                raise ConflictError("La ejecución solicitada ya no está disponible")
            if result["estado"] == "en_ejecucion":
                self.demo[0]["estado"] = "cancelada"
            return self._demo_state()

    async def _close(self, lease):
        # This service has no physical dispatch path. Only its own local lease
        # can be closed. Unknown reservations from previous processes remain blocked.
        async def no_physical_work(_vehicle):
            return True
        result = await self.closer.close(lease, lease.owner, no_physical_work)
        self.token_hash = None
        self.module = None
        self.demo = None
        return result

    async def close(self, sid, token, vehicle):
        async with self.lock:
            return await self._close(self._authenticate(sid, token, vehicle))

    async def reconcile(self, pending):
        async with self.lock:
            lease = self.reservation.current()
            if lease and any(row["id_sesion"] == lease.owner and row["id_vehiculo"] == lease.vehicle_id
                             for row in pending):
                await self._close(lease)
