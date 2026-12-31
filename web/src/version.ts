// Which build of the page this is. build.mjs puts the two values in.
import { element } from './dom';
import { version } from './small-texts';

/** The first 7 letters of the commit, or nothing when it is not known. */
declare const BUILD_COMMIT: string;
/** The time of the build, as `2026-12-31 05:12`, in UTC. */
declare const BUILD_TIME: string;

export const versionLine = (): HTMLElement => element('p', 'note version', version(BUILD_COMMIT, BUILD_TIME));
