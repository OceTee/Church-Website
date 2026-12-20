// Advice shown when the sound reaching the computer is so loud it distorts.
// Seen on the church's Linux PC and a test laptop: the computer's own input
// volume was far above its 0 dB point (34% where 10% is already full), which
// adds about 30 dB and turns room hiss into a constant roar.
export const TOO_LOUD_ADVICE =
  "The sound reaching this computer is too loud and is distorting, so speech can't be recognised. " +
  "Turn down the computer's input volume: on Linux, Settings → Sound → Input → Volume, to about 10–20%; " +
  "on Windows, Settings → System → Sound → Input → Volume, to about 50%. " +
  "If it is still too loud, turn down the mixer's output to this computer. The level bar should move with speech " +
  "and rarely reach the end.";
