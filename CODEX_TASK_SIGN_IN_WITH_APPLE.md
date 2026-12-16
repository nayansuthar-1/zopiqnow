# Codex task — Sign in with Apple (Dart side), all three Flutter apps

You are working in the `zopiqnow` Flutter monorepo at the repository root.
Melos workspace; three apps under `apps/customer`, `apps/vendor`, `apps/rider`;
shared design system in `packages/zopiq_ui`.

## The goal

Implement **Sign in with Apple** in all three apps, native flow only, iOS only.

This is App Store **Guideline 4.8**: all three apps already offer "Continue with
Google", and an app that offers a third-party login must also offer one that lets
the user keep their email address private. Email OTP does not qualify — the whole
mechanism is the address. Without this, the customer app gets rejected. Build 31
has already been rejected once for other reasons; this is the next one in line.

This task is **the Dart and the two pubspec lines only**. Xcode capabilities, the
Apple Developer portal, and the Supabase provider config are a human's job and
are explicitly out of scope. Do not attempt them, and do not edit any
`.xcodeproj`, `.pbxproj`, `Runner.entitlements`, or `Info.plist`.

## Hard constraints — read these before writing code

1. **Version freeze.** This repo pins every dependency exactly and forbids
   version changes outside an approved task. This task *is* that approval, and it
   covers exactly two lines per app:
   - `sign_in_with_apple:` — pin an exact version, no caret.
   - `crypto:` — promote from transitive to a **direct** dependency at the version
     already in the root `pubspec.lock`, which is **3.0.7**. Pin `crypto: 3.0.7`.

   After the resolve, `git diff pubspec.lock` must show **only** the new packages
   and **nothing else bumped**. If anything else moves, stop and report it rather
   than committing. Do not run `flutter pub upgrade`.

2. **Do not touch `apps/*/pubspec.yaml` `version:` fields.** The release script
   owns those. Note: `apps/customer/pubspec.yaml` may already carry an
   uncommitted bump to `1.0.0+31` — leave it exactly as you found it.

3. **Do not write or fix Flutter tests.** This project hands over manual steps
   instead. The suites are already red on `main` (116/133) and that is not yours
   to fix. Do not add a test file.

4. **Do not run `dart format`.** The installed formatter rewrites unrelated code.
   Hand-format new code to match the surrounding file: single quotes, trailing
   commas, explicit types on locals (`strict-inference` and `strict-raw-types`
   are on), and `package:` imports only (`always_use_package_imports`).

5. **Surgical changes only.** Do not refactor, re-style, or "improve" adjacent
   code. Every changed line must trace to this task.

6. **Match the house comment style.** This codebase documents *why*, at length,
   in doc comments — read the Google path in
   `apps/customer/lib/features/auth/data/datasources/auth_supabase_datasource.dart`
   before you write a line, and write in the same register. Terse code with no
   reasoning will not match.

## The existing shape you are mirroring

The Google path is the template. Read all three before starting:

| App | Datasource | Sign-in page |
|---|---|---|
| customer | `apps/customer/lib/features/auth/data/datasources/auth_supabase_datasource.dart` (`signInWithGoogle`, ~line 138) | `apps/customer/lib/features/auth/presentation/pages/email_page.dart` (button ~line 496) |
| vendor | `apps/vendor/lib/features/auth/data/vendor_auth_datasource.dart` (`signInWithGoogle`, ~line 144) | `apps/vendor/lib/features/auth/presentation/pages/sign_in_page.dart` |
| rider | `apps/rider/lib/features/auth/data/rider_auth_datasource.dart` (`signInWithGoogle`, ~line 139) | `apps/rider/lib/features/auth/presentation/pages/auth_pages.dart` |

Note the asymmetry and preserve it: the customer datasource returns an
`AuthUser`; the vendor and rider ones return a record
`({Vendor? vendor, String email})` / `({Rider? rider, String email})`, because
Google says who you are and `restaurant_staff` / `delivery_partners` says whether
you may be here. **Apple changes none of that gating** — the Apple path returns
the same record shape and the same staff/partner check runs after it.

Failure types live in:
- customer: `apps/customer/lib/features/auth/domain/repositories/auth_repository.dart`
  — `sealed class AuthFailure` (line 102), with `GoogleSignInCancelled` (135) and
  `GoogleSignInFailure` (139).
- vendor: `VendorGoogleCancelled` in `vendor_auth_datasource.dart:93`.
- rider: `RiderGoogleCancelled` in `rider_auth_datasource.dart:78`.

`supabase_flutter` is pinned at **2.8.0** and already ships `generateRawNonce()`
on the auth client — use it, do not hand-roll a nonce.

## What to build

### 1. Dependencies (all three `pubspec.yaml`)

Add `sign_in_with_apple` (exact pin) and `crypto: 3.0.7`. Run
`flutter pub get` from the workspace root once, then inspect `git diff pubspec.lock`.

### 2. The nonce dance — not optional

Apple's id token is only trustworthy if the nonce round-trips:

1. `final String rawNonce = _auth.generateRawNonce();`
2. Hand Apple the **SHA-256** of it: `sha256.convert(utf8.encode(rawNonce)).toString()`
   as `nonce:` on `SignInWithApple.getAppleIDCredential`.
3. Give Supabase the id token **and the raw nonce**, so it can check them against
   each other:
   ```dart
   // ignore: experimental_member_use
   final AuthResponse response = await _auth.signInWithIdToken(
     provider: OAuthProvider.apple,
     idToken: credential.identityToken!,
     nonce: rawNonce,
   );
   ```

Keep the `// ignore: experimental_member_use` and a comment saying why, exactly as
the Google path does.

Request scopes `email` and `fullName`.

### 3. ⚠️ Apple sends the user's name exactly once, ever

`givenName` and `familyName` arrive on the **first** authorization for that Apple
ID and are `null` on every sign-in afterwards — including after a reinstall. If
the first response is not captured and written there and then, the name is gone
for good, and the only route back is the user revoking the app in iOS Settings.

Write it to the **`zopiq_full_name`** metadata key
(`AuthSupabaseDataSource.nameMetadataKey`), and **only when that key is currently
empty**. The datasource already states the rule this follows: *the provider's
value is a default, the customer's is an answer* — a customer who renamed
themselves must not be silently renamed back. Do not write Apple's name to
`full_name`.

Only the customer app has a name to store. Vendor and rider carry no profile name
from the provider — do not invent one for them.

### 4. Hide My Email is a real address

Apple returns `…@privaterelay.appleid.com` when the user hides their address. The
relay forwards, so the Brevo order mail still arrives. Nothing may assume an email
is typeable or memorable, and **nothing may match a user by address across
providers**. For vendor and rider, this has a consequence worth a comment: a
partner who signs in with Apple and hides their address gets a relay address that
will *not* match the `restaurant_staff` / `delivery_partners` row ops created for
their real address, and they will land on the existing "Not a partner account"
screen. That is the correct behaviour and that screen already exists — do not
special-case it, but do say so in a doc comment.

### 5. Its own failure types

Add `AppleSignInCancelled` / `AppleSignInFailure` to the customer's `AuthFailure`
hierarchy, and `VendorAppleCancelled` / `RiderAppleCancelled` alongside their
Google twins. **Dismissing the sheet is a choice, not a failure** — the Google
path already draws that line and the Apple path draws it the same way:
`SignInWithAppleAuthorizationException` with
`AuthorizationErrorCode.canceled` becomes the cancelled type and is swallowed by
the screen; everything else is reported to `CrashReporter` with a string saying
*which* failure it was (follow `_reportGoogleFailure`) and shown to the user as
one sentence.

### 6. The button — iOS only

Gate on `Platform.isIOS`. On Android, `sign_in_with_apple` falls back to a browser
flow needing a Services ID, a return URL and a client secret — a whole second
setup for a button no Android user wants and no guideline requires. On Android the
button must not render at all.

Place it directly beneath "Continue with Google" in each app's sign-in page, using
the same `ZopiqButton`/`OutlinedButton` shape as its neighbour so the two read as
one pair. Use black-on-white (light) / white-on-black (dark) with the Apple glyph
and the label **"Continue with Apple"**. Follow Apple's Human Interface
Guidelines for the mark; do not restyle it into the brand orange.

The customer app routes Google through a consent gate
(`_askConsentThenGoogle` / `_onGooglePressed` in `email_page.dart`) — the legal
consent tick is recorded before sign-in. **Apple must go through the same gate.**
Do not bypass it.

Also call `prepareGoogleSignIn`'s equivalent only if one is needed — Apple's sheet
is a system sheet with no plugin warm-up, so there is nothing to pre-warm. Do not
add a no-op.

### 7. One follow-on obligation — write it down, do not build it

Apple requires apps offering Sign in with Apple to **revoke the token when the
account is deleted**. `deleteAccount()`
(`auth_supabase_datasource.dart:267`) does not do this. It is not a first-review
blocker but it is an enforcement item. Add a `// TODO(apple-revoke):` comment at
`deleteAccount` naming the obligation, and a short section in
`IOS_PARITY_AND_LAUNCH.md` under §3.1 recording that it is owed. Do not implement
revocation.

## Definition of done

1. `flutter analyze` from the workspace root reports **no new issues**. There are
   24 pre-existing ones; your change must not add to them. Paste the before/after
   counts.
2. `git diff pubspec.lock` shows only `sign_in_with_apple` (and its platform
   packages) added and `crypto` moved transitive → direct. Nothing bumped.
3. All three apps still build for Android: `flutter build apk --debug` per app, or
   at minimum `flutter analyze` clean plus a successful `flutter pub get`. The
   Apple button must be absent from the Android widget tree.
4. Update **`IOS_PARITY_AND_LAUNCH.md` §3.1**: mark the Dart half (queue step 2a)
   done, with the date, and leave 2b (the human's portal/Xcode/Supabase work)
   open and spelled out.
5. Report, in your final message:
   - every file you touched and why, one line each;
   - the exact `sign_in_with_apple` version you pinned and why that one;
   - **the manual steps still owed**, as a checklist the owner can act on without
     reading the code: Apple Developer portal capability on all three App IDs,
     the Xcode capability on all three targets, and the Apple provider plus all
     three bundle ids in Supabase's client-ids list.

## Files you must not touch

`apps/*/ios/**`, `apps/*/android/**`, `supabase/migrations/**` and
`packages/zopiq_ui/**`.

Under `apps/*/lib/**/presentation/`, change **only the three sign-in pages named
above**. A UI pass landed across all three apps on 2026-12-16 (commits `f2c6aaa`
→ `abef4ad`, written up in `UI_AUDIT_2026-12-16.md`); it is finished and pushed,
so there is nothing to collide with, but it touched the shells, the nav bar, the
auth screens' keyboard behaviour and the shared theme. Read
`UI_AUDIT_2026-12-16.md` before you restyle anything, and do not undo it.

Two things from that pass that bear directly on this task:

- **The sign-in pages already set `textInputAction` and `autofillHints`** on
  their email fields. Keep them. The Apple button goes *beneath* "Continue with
  Google" without disturbing the fields above it.
- **The theme now supplies `errorBorder`, `focusedErrorBorder` and
  `errorStyle`.** Do not add per-field error styling; it is handled centrally.

If you believe something outside that boundary must change, stop and say so
rather than changing it.
