//! Shared captcha puzzle. Hash the 16 seed bytes, the big-endian index and
//! the canonical unsigned decimal nonce, with no separators or padding.
#![no_std]

use sha2::{Digest, Sha256};

fn digest(seed: &[u8; 16], index: u32, nonce: u64) -> [u8; 32] {
    let mut digits = [0_u8; 20];
    let mut remaining = nonce;
    let mut start = digits.len();
    for slot in digits.iter_mut().rev() {
        *slot = b'0' + u8::try_from(remaining % 10).unwrap_or_default();
        start -= 1;
        remaining /= 10;
        if remaining == 0 {
            break;
        }
    }
    Sha256::new()
        .chain_update(seed)
        .chain_update(index.to_be_bytes())
        .chain_update(digits.get(start..).unwrap_or_default())
        .finalize()
        .into()
}

/// Number of consecutive zero bits starting at the most significant bit.
pub fn leading_zero_bits(seed: &[u8; 16], index: u32, nonce: u64) -> u32 {
    let mut zeros = 0;
    for byte in digest(seed, index, nonce) {
        zeros += byte.leading_zeros();
        if byte != 0 {
            break;
        }
    }
    zeros
}

pub fn check(seed: &[u8; 16], index: u32, nonce: u64, bits: u32) -> bool {
    leading_zero_bits(seed, index, nonce) >= bits
}

/// First solution in the half-open range `from..to`.
pub fn search(seed: &[u8; 16], index: u32, bits: u32, from: u64, to: u64) -> Option<u64> {
    (from..to).find(|&nonce| check(seed, index, nonce, bits))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SEED: [u8; 16] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

    #[test]
    fn published_vectors() {
        for (index, nonce, bits, expected) in [
            (
                0,
                0,
                0,
                "83027ea2148bb2ce4c943656d2c0a07b10361b35b3c312d8eb238e8a9e0fcd80",
            ),
            (
                1,
                42,
                1,
                "7edaa4d619d691ee2660e64de4d47ea9beea3451d173443a776f57546215e669",
            ),
            (
                2,
                7346,
                18,
                "00003efcc9cd311cfa613836c25978af117cd4bbcc1a927b1d01a24001a36b44",
            ),
            (
                3,
                20889,
                16,
                "0000ed8ece16837296374ee57ec335a9b876369505dc72e8479ee843adf265d9",
            ),
            (
                0x0102_0304,
                u64::MAX - 1,
                2,
                "39423b4513b8d9b3d269878125d162d741f129d4af9626edbbbb5e7dab8af330",
            ),
        ] {
            assert_eq!(hex::encode(digest(&SEED, index, nonce)), expected);
            assert_eq!(leading_zero_bits(&SEED, index, nonce), bits);
            assert!(check(&SEED, index, nonce, bits));
            assert!(!check(&SEED, index, nonce, bits + 1));
        }
    }

    #[test]
    fn search_bounds() {
        assert_eq!(search(&SEED, 2, 15, 0, 7346), None);
        assert_eq!(search(&SEED, 2, 15, 7346, 7347), Some(7346));
        assert_eq!(search(&SEED, 2, 0, 7, 7), None);
        assert_eq!(search(&SEED, 2, 0, 7, 9), Some(7));
    }
}
