import { createHash } from 'node:crypto';

import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';

const expoPushUrl = 'https://exp.host/--/api/v2/push/send';
const maxEventAgeMs = 5 * 60 * 1000;
const sessionTypes = new Set(['SESSION_OPENED', 'SCHEDULE_CHANGED']);
const leaveTypes = new Set(['LEAVE_SUBMITTED', 'LEAVE_APPROVED', 'LEAVE_REJECTED']);

function validId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 400
    && value !== '.' && value !== '..' && !value.includes('/');
}

function ids(value) {
  return Array.isArray(value) ? [...new Set(value.filter(validId))] : [];
}

function* batches(values, size) {
  for (let index = 0; index < values.length; index += size) {
    yield values.slice(index, index + size);
  }
}

function firebaseServices() {
  const app = getApps()[0] ?? initializeApp({
    credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)),
  });
  return { auth: getAuth(app), db: getFirestore(app) };
}

async function profilesById(db, userIds) {
  const users = db.collection('users');
  const profiles = [];
  for (const batch of batches(userIds, 100)) {
    const snapshots = await db.getAll(...batch.map((uid) => users.doc(uid)));
    profiles.push(...snapshots.filter((snapshot) => snapshot.exists));
  }
  return profiles;
}

async function classStudents(db, memberIds) {
  const profiles = await profilesById(db, memberIds);
  const matchedIds = new Set(profiles.filter((profile) => profile.get('role') === 'student')
    .map((profile) => profile.id));
  for (const batch of batches(memberIds.filter((id) => !matchedIds.has(id)), 30)) {
    const result = await db.collection('users').where('identifier', 'in', batch).get();
    profiles.push(...result.docs);
  }
  return [...new Map(profiles.filter((profile) => profile.get('role') === 'student')
    .map((profile) => [profile.id, profile])).values()];
}

function sessionNotification(type, uid, session, sessionId) {
  const title = String(session.title || 'Sesi praktikum').slice(0, 150);
  const location = String(session.locationName || session.location || 'lokasi praktikum').slice(0, 150);
  if (type === 'SESSION_OPENED' && session.status === 'open' && session.openedBy === uid) {
    return {
      occurredAt: session.openedAt,
      title: 'Sesi Praktikum Dibuka',
      body: `${title} sudah dibuka di ${location}. Silakan lakukan presensi.`,
      data: { sessionId, classId: session.classId, route: '/presensi' },
    };
  }
  if (type === 'SCHEDULE_CHANGED' && session.status === 'scheduled'
    && session.updatedAt instanceof Timestamp && session.createdAt instanceof Timestamp
    && session.updatedAt.toMillis() > session.createdAt.toMillis()) {
    return {
      occurredAt: session.updatedAt,
      title: 'Jadwal Praktikum Diperbarui',
      body: `Jadwal atau lokasi ${title} telah diperbarui. Lokasi: ${location}.`,
      data: { sessionId, classId: session.classId, route: '/schedule' },
    };
  }
  return null;
}

function leaveNotification(type, uid, leave, leaveRequestId) {
  const data = { sessionId: leave.sessionId, classId: leave.classId, leaveRequestId };
  if (type === 'LEAVE_SUBMITTED' && leave.studentId === uid && leave.status === 'pending') {
    return {
      occurredAt: leave.createdAt,
      title: 'Pengajuan Izin Baru',
      body: 'Ada pengajuan izin baru untuk kelas praktikum. Buka aplikasi untuk meninjaunya.',
      data: { ...data, route: '/review-izin' },
    };
  }
  const decision = type === 'LEAVE_APPROVED' ? 'approved' : 'rejected';
  if (type !== 'LEAVE_SUBMITTED' && leave.reviewedBy === uid && leave.status === decision) {
    const label = decision === 'approved' ? 'Disetujui' : 'Ditolak';
    return {
      occurredAt: leave.reviewedAt,
      title: `Pengajuan Izin ${label}`,
      body: `Pengajuan izin praktikum Anda telah ${label.toLowerCase()} oleh Asisten.`,
      data: { ...data, route: '/kehadiran' },
    };
  }
  return null;
}

async function sendToExpo(tokens, message, fetchPush) {
  const tickets = new Map();
  const expoAccessToken = process.env.EXPO_PUSH_ACCESS_TOKEN;
  for (const batch of batches(tokens, 100)) {
    try {
      const response = await fetchPush(expoPushUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(expoAccessToken ? { Authorization: `Bearer ${expoAccessToken}` } : {}),
        },
        body: JSON.stringify(batch.map((to) => ({ ...message, to, sound: 'default', channelId: 'practicum-alerts' }))),
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        console.warn('Expo Push Service rejected batch', response.status);
        continue;
      }
      const { data } = await response.json();
      if (Array.isArray(data)) batch.forEach((token, index) => tickets.set(token, data[index]));
    } catch {
      // A timeout cannot establish whether Expo received the batch.
      console.warn('Expo Push Service batch did not return tickets');
    }
  }
  return tickets;
}

async function dispatch(db, recipients, eventRef, uid, type, notification, fetchPush) {
  const targets = recipients.map((profile) => ({
    profile,
    tokens: ids(profile.get('pushTokens')).filter((token) => /^(Exponent|Expo)PushToken\[[\w-]+\]$/.test(token)),
  }));
  const tokens = [...new Set(targets.flatMap((target) => target.tokens))];
  const { title, body, data } = notification;
  const tickets = await sendToExpo(tokens, { title, body, data: { ...data, type } }, fetchPush);
  const acceptedCount = tokens.filter((token) => tickets.get(token)?.status === 'ok').length;

  for (const group of batches(targets, 200)) {
    const batch = db.batch();
    for (const { profile, tokens: userTokens } of group) {
      const ticketIds = userTokens.map((token) => tickets.get(token))
        .filter((ticket) => ticket?.status === 'ok' && typeof ticket.id === 'string')
        .map((ticket) => ticket.id);
      const status = ticketIds.length ? 'sent' : userTokens.length ? 'failed' : 'skipped';
      batch.set(db.collection('notifications').doc(`${eventRef.id}_${profile.id}`), {
        recipientUid: profile.id, senderUid: uid, type, title, body, data, status,
        expoTicketIds: ticketIds, sentAt: FieldValue.serverTimestamp(),
      });
      const invalidTokens = userTokens.filter((token) => tickets.get(token)?.details?.error === 'DeviceNotRegistered');
      if (invalidTokens.length) {
        batch.update(profile.ref, { pushTokens: FieldValue.arrayRemove(...invalidTokens) });
      }
    }
    await batch.commit();
  }
  await eventRef.update({ acceptedCount, tokenCount: tokens.length, completedAt: FieldValue.serverTimestamp() });
  return Response.json({ ok: tokens.length === acceptedCount, acceptedCount, tokenCount: tokens.length });
}

export function createDispatchHandler(getServices = firebaseServices, fetchPush = fetch) {
  return async function dispatchNotification(request) {
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return Response.json({ error: 'unauthenticated' }, { status: 401 });

    const input = await request.json().catch(() => null);
    const { type, id } = input ?? {};
    if ((!sessionTypes.has(type) && !leaveTypes.has(type)) || !validId(id)) {
      return Response.json({ error: 'invalid-event' }, { status: 400 });
    }

    try {
      const { auth, db } = getServices();
      const actor = await auth.verifyIdToken(token, true).catch(() => null);
      if (!actor) return Response.json({ error: 'unauthenticated' }, { status: 401 });

      const isSession = sessionTypes.has(type);
      const submitted = type === 'LEAVE_SUBMITTED';
      const [target, profile] = await Promise.all([
        db.collection(isSession ? 'sessions' : 'leaveRequests').doc(id).get(),
        db.collection('users').doc(actor.uid).get(),
      ]);
      const targetData = target.data();
      if (!targetData || !validId(targetData.classId) || profile.get('role') !== (submitted ? 'student' : 'assistant')) {
        return Response.json({ error: 'forbidden' }, { status: 403 });
      }
      const classDoc = await db.collection('classes').doc(targetData.classId).get();
      const assistants = ids(classDoc.get('assistantIds'));
      if (!classDoc.exists || (!submitted && !assistants.includes(actor.uid))) {
        return Response.json({ error: 'forbidden' }, { status: 403 });
      }

      const notification = isSession
        ? sessionNotification(type, actor.uid, targetData, id)
        : leaveNotification(type, actor.uid, targetData, id);
      const occurredAt = notification?.occurredAt;
      const eventTime = occurredAt instanceof Timestamp ? occurredAt.toMillis() : null;
      if (!eventTime || Date.now() - eventTime > maxEventAgeMs) {
        return Response.json({ error: 'event-not-current' }, { status: 409 });
      }

      const eventId = createHash('sha256').update(JSON.stringify([
        type, id, occurredAt.seconds, occurredAt.nanoseconds,
      ])).digest('hex');
      const eventRef = db.collection('pushDispatches').doc(eventId);
      if ((await eventRef.get()).exists) return Response.json({ ok: true, duplicate: true });
      const recipients = isSession
        ? await classStudents(db, ids(classDoc.get('memberUids')))
        : (await profilesById(db, submitted ? assistants : ids([targetData.studentId])))
            .filter((recipient) => recipient.get('role') === (submitted ? 'assistant' : 'student'));

      try {
        await eventRef.create({ type, targetId: id, startedAt: FieldValue.serverTimestamp() });
      } catch (error) {
        if (error?.code === 6) return Response.json({ ok: true, duplicate: true });
        throw error;
      }
      return await dispatch(db, recipients, eventRef, actor.uid, type, notification, fetchPush);
    } catch (error) {
      console.error('Push dispatch failed', type, error?.code ?? error?.name);
      return Response.json({ error: 'dispatch-failed' }, { status: 503 });
    }
  };
}

export const dispatchNotification = createDispatchHandler();
