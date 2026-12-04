# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Related repository

The marketing/legal website (lenderoo.com) lives in a separate sibling repo
at `D:\Repos\Personal Repos\lenderoo.com` — a Vite + React SPA with its own
`CLAUDE.md`. It hosts the public Privacy Policy and Data Deletion pages,
which describe (in prose) how account deletion behaves in this app. When
changing anything about what account deletion does here (see
`supabase/functions/delete-account/`), check whether that website copy needs
updating to match — it's a separate repo, so it won't show up automatically
in a diff of this one.

## Notifications

`docs/NOTIFICATIONS.md` is the single source of truth for every situation
that sends a push notification — trigger-based (DB webhook → edge function)
and scheduled (pg_cron jobs). **Any change that adds, removes, or alters a
notification trigger, its copy/timing, or the conditions under which it
fires must update that file in the same change** — new DB trigger, new
cron job, new case in `push-notifications`' `buildMessages()`, a new
`NotificationData` type in `lib/notifications.ts`, or a change to
`notification_settings` columns all count. Treat an out-of-date
`docs/NOTIFICATIONS.md` as a bug, not a nice-to-have.

## Ads

`docs/ADS-PLAN.md` holds the rules (§2 is non-negotiable): one quiet banner
only, never interstitials/app-open/rewarded/native ads; never on Settings,
forms, lending flows, sign-in, onboarding or any sheet/modal; 7-day grace
period; PG content; non-personalised if consent or tracking is declined; a
Supabase kill switch; Remove ads forever.

- **Where:** the bar is `components/QuietBanner.tsx`, rendered by the floating
  tab bar (`app/(tabs)/_layout.tsx`) and by Borrowed. `isAdScreen()` lists the
  screens; adding one is a product decision, so check with Alana. Screens with
  the bar pad their scroll content with `useBannerSpace()`.
- **Never out of sight:** the banner must only be mounted while visible (a
  hidden banner that loads or refreshes is an unseen impression, against
  AdMob policy).
- **Rules:** `lib/ads/should-show-ads.ts` (pure, 100% tested); state in
  `contexts/AdsContext.tsx`; consent in `lib/ads/consent.ts`.
- **Kill switch:** `app_config` row `ads` → `{"enabled": true|false}`
  (migration 050), changed in the Supabase dashboard only.
- **Ids:** AdMob app ids `ADMOB_ANDROID_APP_ID` / `ADMOB_IOS_APP_ID` (native,
  `app.config.ts`) and banner units `EXPO_PUBLIC_ADMOB_BANNER_IOS` /
  `_ANDROID`, as EAS env vars. Development builds always use Google's test
  ids; a release build without unit ids shows no ads.
- **Testing:** `EXPO_PUBLIC_ADS_DEV_FORCE=1` in `.env.local` (development only)
  skips the kill switch and grace period. Never tap a real ad on our own
  devices.
- **Remove ads:** scaffolding behind `FEATURES.ENABLE_REMOVE_ADS` (off);
  `lib/ads/remove-ads.ts` isn't wired to a store yet (plan step P1).
- Store/legal answers and the QA checklist: `docs/ADS-STORE-DRAFTS.md`.

## Blocking and reports

- **Migration 055.** `user_blocks` (only the blocker can read a row; writes
  go through `block_user()` / `unblock_user()`) and `content_reports`
  (reporter writes and reads their own; moderation happens in the Supabase
  dashboard: set `status` to `actioned` or `dismissed`, add
  `moderator_notes`, `resolved_at`).
- **A block** deletes the friendship both ways, cancels pending borrow
  requests, removes both from each other's friend groups, and hides each
  from the other in `search_users`, `find_user_by_friend_code` and the
  `match-contacts` function. Friend requests across a block are dropped
  silently by a trigger. Items already lent stay visible to the borrower
  (items RLS: "Borrowers can view items they have borrowed").
- **Reports** push the moderators: `push-notifications` reads the
  `MODERATOR_USER_IDS` function secret (comma-separated Lenderoo user ids).
  App Store guideline 1.2 expects reports to be acted on within 24 hours.
- **UI:** `components/ActionMenu.tsx` (the ⋯ sheets), `ReportModal.tsx`,
  `hooks/useBlockUser.ts`, `app/blocked-users.tsx`; wording and validation
  in `lib/safety.ts` (tested). Check script: `node scripts/check-blocks-reports.mjs`
  against the local stack.

## Project Overview

This is a React Native app using Expo Router with NativeWind for styling. The project uses Yarn 4.5.0 as the package manager and is configured with React Native's New Architecture enabled for both iOS and Android.

**Key Technologies:**
- **Expo Router** (Expo SDK 58) for file-based routing
- **NativeWind** (v4.2.1) for Tailwind CSS styling
- **React Native** 0.88.1 with React 19.3.0 (Expo SDK 58)
- **TypeScript** with strict mode enabled
- **Biome** for linting and formatting
- **Jest** for testing
- **Supabase** for backend (auth, database, storage)
- **Lucide React Native** for icons

## Common Commands

### Development
```bash
# Start development server with tunnel
yarn start

# Run on Android
yarn android

# Run on iOS
yarn ios

# Run on web
yarn web

# Run tests in watch mode
yarn test
```

### Linting and Formatting
Use Biome for code quality:
```bash
# Format code
npx @biomejs/biome format --write .

# Lint code
npx @biomejs/biome lint .

# Check both
npx @biomejs/biome check .
```

## Architecture

### File-Based Routing (Expo Router)

The app uses Expo Router with typed routes enabled. Routes are defined by the file structure in the `app/` directory:

- **`app/_layout.tsx`**: Root layout that handles authentication and navigation
- **`app/(auth)/`**: Authentication screens (sign-in, sign-up)
- **`app/(tabs)/_layout.tsx`**: Main tab navigator layout
- **`app/(tabs)/index.tsx`**: Home tab
- **`app/(tabs)/library/`**: Library tab with item management
- **`app/(tabs)/explore/`**: Explore tab for discovering books
- **`app/(tabs)/friends/`**: Friends tab
- **`app/(tabs)/settings/`**: Settings/profile tab
- **`app/add-item.tsx`**: Modal screen for adding items
- **`app/+not-found.tsx`**: 404 error screen

### Provider Hierarchy

The app is wrapped in multiple providers:

1. **SafeAreaProvider**: Handles safe area insets
2. **ThemeProvider**: Custom theme context for dark/light mode
3. **AuthProvider**: Handles user authentication state
4. **React Navigation ThemeProvider**: Applies theme to navigation
5. **StatusBar**: Configured based on color scheme

### Styling with NativeWind

This project uses **NativeWind v4**, which brings Tailwind CSS to React Native:

- Use `className` prop for styling (e.g., `className="flex-1 bg-background"`)
- Configuration in `tailwind.config.js`
- Global styles in `global.css`
- Custom UI components in `components/ui/` (button, text, card, avatar, etc.)
- Dark mode support via `dark:` prefix (e.g., `className="bg-white dark:bg-black"`)

**Important**: Always use NativeWind's `className` for styling. Do NOT use Tamagui components or styling patterns.

### UI Component Library

Custom UI components are located in `components/ui/`:
- `Button` - Styled button with variants
- `Text` - Typography with variants (h1, h2, h3, small, muted, etc.)
- `Card` - Card components (Card, CardHeader, CardContent, CardFooter)
- `Avatar` - User avatar with fallback
- `Separator` - Visual divider
- `Label` - Form labels
- `Select` - Dropdown selector

Always use these components instead of creating custom styled components.

**Critical rule: always reach for an existing component before writing a new one.** Before using a raw `Pressable`, `View`, or `Text` for interactive or styled elements, check `components/ui/` first. Specifically:
- Use `Button` (with `variant` and `size` props) for all tappable actions — never a raw `Pressable` styled to look like a button.
- Use `Text` from `components/ui/text` inside `Button` so the `TextClassContext` colour propagation works correctly.
- Use `Card`, `Input`, `Label`, etc. from `components/ui/` where they fit.

This applies to new screens, modals, and any edits to existing screens.

### Import Path Resolution

The project uses baseUrl `"."` in `tsconfig.base.json`, allowing imports like:
```typescript
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
```

Components are in `components/`, utilities in `lib/`, hooks in `hooks/`.

### Metro Configuration

- Custom Metro config in `metro.config.js`
- `.mjs` files are supported via `sourceExts`
- CSS is enabled for web builds
- NativeWind CSS output configured

### New Architecture Enabled

React Native 0.82+ always runs the New Architecture (there is no opt-out flag any more). This requires building development builds; the app won't run in Expo Go with native features that depend on the new architecture.

## Code Style

### Biome Configuration

The project uses Biome (v1.5.1) with custom rules:

- **Line width**: 90 characters
- **Indentation**: 2 spaces
- **Trailing commas**: ES5 style
- **JSX quotes**: Double quotes
- **Semicolons**: As needed (automatic insertion)
- **Quote style**: Single quotes
- **Console logs**: Error level (no console.log allowed in production code)

Many common linting rules are disabled to allow flexibility. Organize imports is disabled.

### TypeScript Configuration

- **Strict mode enabled** in `tsconfig.json`
- Base configuration has `strictNullChecks: true` but other strict checks are relaxed
- `noImplicitAny`, `noUnusedLocals`, `noUnusedParameters` are all disabled in base config
- Target: ES2020
- JSX: `react-jsx` (automatic runtime)

### Styling Guidelines

**Use NativeWind classes for all styling:**

```tsx
// ✅ CORRECT - Use NativeWind className
<View className="flex-1 bg-background p-4">
  <Text className="text-lg font-bold text-foreground">Hello</Text>
</View>

// ❌ WRONG - Don't use inline styles or Tamagui
<View style={{ flex: 1, padding: 16 }}>
  <Text>Hello</Text>
</View>
```

**Use custom UI components:**

```tsx
// ✅ CORRECT - Use existing UI components
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';

<Button onPress={handlePress}>
  <Text>Click me</Text>
</Button>

// ❌ WRONG - Don't create custom styled components
<Pressable style={styles.button}>
  <Text style={styles.text}>Click me</Text>
</Pressable>
```

## Important Notes

### Keyboard handling on Android

See `docs/KEYBOARD_HANDLING.md` for the full write-up.

**TL;DR**: `android.softwareKeyboardLayoutMode` is `"pan"` in `app.json`
(not the RN default `"resize"`). This lets `KeyboardAwareScrollView`
measure the keyboard accurately. Every form screen uses:

```tsx
<KeyboardAwareScrollView
  keyboardShouldPersistTaps="handled"
  enableOnAndroid
  extraScrollHeight={24}
>
```

For **Modal-based sheets** that don't inherit `windowSoftInputMode`:
- Plain content → `KeyboardAwareScrollView` (see `components/FeedbackModal.tsx`)
- With `FlatList` → manual `Keyboard.addListener` (see friend picker in `app/item/[id].tsx`)
- Pad bottom with `useSafeAreaInsets().bottom` (see `components/AvatarPickerModal.tsx`).

### Authentication

The app uses Supabase for authentication:
- Sign up/sign in flows in `app/(auth)/`
- Auth context in `contexts/AuthContext.tsx`
- Protected routes redirect to sign-in if not authenticated
- User session persisted with AsyncStorage

### Database

Supabase PostgreSQL database with:
- `users` - User profiles
- `items` - Items in user's library
- `friend_connections` - User friendships
- `borrow_requests` - Borrow request system

Migrations located in `supabase/migrations/`. See `SUPABASE_SETUP.md` for setup instructions.

### Toast Notifications

Toast notifications use the `burnt` library:
- Import from `@/lib/toast`
- Usage: `toast.success("Message")`, `toast.error("Error")`
- Native toasts work on iOS and Android

### Icons

Use Lucide React Native for all icons:

```tsx
import * as LucideIcons from 'lucide-react-native';

<LucideIcons.Home size={24} color="#000" />
```

### Theme Handling

The app supports dark/light mode:
- Theme context in `contexts/ThemeContext.tsx`
- System theme detection automatic
- Manual theme switcher in settings
- Use dark: prefix for dark mode styles: `className="bg-white dark:bg-black"`

### Safe Area

Always wrap screens in `SafeAreaWrapper`:

```tsx
import { SafeAreaWrapper } from '@/components/SafeAreaWrapper';

export default function Screen() {
  return (
    <SafeAreaWrapper>
      {/* Your content */}
    </SafeAreaWrapper>
  );
}
```

### Type Safety

All database types defined in `lib/types.ts`:
- `User`, `Item`, `Friend`, `BorrowRequest`, etc.
- Service functions have proper TypeScript types
- Use type imports: `import type { Item } from 'lib/types'`
