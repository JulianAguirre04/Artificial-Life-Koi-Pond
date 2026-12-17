import { CONFIG } from './config';
import { Fish } from './fish';
import { Rng } from './rng';
import { Food } from './food';
import { geneCrossover, mutateGenome, randomGenome } from './genome';

export class World {
    fish: Fish[] = [];
    food: Food[] = [];
    rng: Rng;
    tick = 0;
    nextId = 1;
    foodTimer = 0;
    births: Fish[] = [];
    starvedCounter = 0;
    oldAgeCounter = 0;
    worldCounter = 0;
    birthCounter = 0;


    constructor(seed: number) {
        this.rng = new Rng(seed);
        for (let i = 0; i < CONFIG.startingFish; i++) {
            const x = this.rng.range(200, CONFIG.tankWidth - 200);
            const y = this.rng.range(200, CONFIG.tankHeight - 200);
            const angle = this.rng.range(0, Math.PI * 2);
            const lifespan = this.rng.range(CONFIG.minLifeSpan, CONFIG.maxLifeSpan);
            this.fish.push(new Fish(this.nextId++, x, y, angle, lifespan, randomGenome(this.rng)));
        }
    }

    step(dt: number) {
        this.spawnFood(dt);
        for (const f of this.fish) this.updateFish(f, dt);
        this.tick++;
        this.food = this.food.filter(p => !p.eaten);
        this.fish = this.fish.filter(f => !f.dead);
        this.fish.push(...this.births);
        this.births = [];
        this.stats(dt);
    }

    private updateFish(f: Fish, dt: number) {
        const { wallMargin, tankWidth, tankHeight } = CONFIG;


        // Wander: nudge the heading of the fish it wants a little random
        f.wanderAngle += this.rng.range(-1, 1) * CONFIG.wanderJitter;
        let desiredX = Math.cos(f.wanderAngle) * f.maxSpeed;
        let desiredY = Math.sin(f.wanderAngle) * f.maxSpeed;


        // Seek: find the closest pellet this fish can see
        let nearest: Food | null = null;
        let nearestDist = f.sight;

        for (const p of this.food) {
            const dx = p.x - f.x;
            const dy = p.y - f.y;
            const d = Math.hypot(dx, dy);
            if (d < nearestDist) {
                desiredX = (dx / d) * f.maxSpeed;
                desiredY = (dy / d) * f.maxSpeed;
                nearest = p;
                nearestDist = d;
            }
        }

        // Walls: near an edge, makes them want to swim back toward center
        let nearWall = false;
        if (f.x < wallMargin) { desiredX = f.maxSpeed; nearWall = true; }
        if (f.x > tankWidth - wallMargin) { desiredX = -f.maxSpeed; nearWall = true; }
        if (f.y < wallMargin) { desiredY = f.maxSpeed; nearWall = true; }
        if (f.y > tankHeight - wallMargin) { desiredY = -f.maxSpeed; nearWall = true; }
        if (nearWall) f.wanderAngle = Math.atan2(desiredY, desiredX);

        // Steer: turn velocity what it wants, limited by turnforce
        let sx = desiredX - f.vx;
        let sy = desiredY - f.vy;
        const len = Math.hypot(sx, sy);
        const maxChange = CONFIG.turnForce * dt;
        if (len > maxChange) {
            sx = (sx / len) * maxChange;
            sy = (sy / len) * maxChange;

        }
        f.vx += sx;
        f.vy += sy;

        // Move, and never leave the tank.
        f.x = Math.min(Math.max(f.x + f.vx * dt, 0), tankWidth);
        f.y = Math.min(Math.max(f.y + f.vy * dt, 0), tankHeight);

        // Pellet consumption
        if (nearest && !nearest.eaten) {
            const dx = nearest.x - f.x;
            const dy = nearest.y - f.y;
            const d = Math.hypot(dx, dy);
            if (d < CONFIG.eatRadius) {
                nearest.eaten = true;
                f.energy = Math.min(f.energy + nearest.energy, CONFIG.maxEnergy);
            }
        }

        // Lifespan: update age and administer the death penelty if lifespan is reached or exceeded
        f.age += dt;
        if (!f.dead && f.age >= f.lifeSpan) {
            f.dead = true;
            f.deathCause = 'Old Age';
            // console.log(`Fish ${f.id} died: ${f.deathCause}`)
            this.oldAgeCounter += 1;
        }

        // Breeding Cooldown
        if (f.breedCooldown > 0) {
            f.breedCooldown -= dt;
        }

        // energy and food manegment
        f.energy -= f.burn * dt;
        if (!f.dead && f.energy <= 0) {
            f.dead = true;
            f.deathCause = 'Starved';
            // console.log(`Fish ${f.id} died: ${f.deathCause}`)
            this.starvedCounter += 1;
        }

        // Mate Seeking/ Prowl Mode 
        let mate: Fish | null = null;
        let mateDistance = f.sight;

        if (this.isReadyToBreed(f)) {
            for (const other of this.fish) {
                if (other === f || !this.isReadyToBreed(other)) continue;
                const dx = other.x - f.x;
                const dy = other.y - f.y;
                const d = Math.hypot(dx, dy);
                if (d < mateDistance) {
                    mateDistance = d;
                    mate = other;
                }
            }
        }

        // Breeding Logic and function (The breeding checklist)
        if (mate
            && this.isReadyToBreed(f)
            && this.isReadyToBreed(mate)
            && mateDistance < CONFIG.freakRadar
            && this.fish.length + this.births.length < CONFIG.maxFish) {
            this.breed(f, mate);
        }
    }

    // Food spawning loop, spawns pellets at a constant rate up to the maximum allowed
    private spawnFood(dt: number) {
        this.foodTimer += dt;
        const interval = 1 / CONFIG.foodPerSecond;
        while (this.foodTimer >= interval) {
            this.foodTimer -= interval;
            if (this.food.length < CONFIG.maxFood) {
                const x = this.rng.range(110, CONFIG.tankWidth - 110)
                const y = this.rng.range(110, CONFIG.tankHeight - 110)
                this.food.push(new Food(this.nextId++, x, y, CONFIG.foodEnergy));
            }
        }
    }

    // Parent fish breeding logic
    private breed(a: Fish, b: Fish) {
        a.energy -= CONFIG.breedCost;
        b.energy -= CONFIG.breedCost;
        a.breedCooldown = CONFIG.breedCooldown;
        b.breedCooldown = CONFIG.breedCooldown;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const angle = this.rng.range(0, Math.PI * 2);
        const baby = new Fish(
            this.nextId++,
            mx,
            my,
            angle,
            this.rng.range(CONFIG.minLifeSpan, CONFIG.maxLifeSpan),
            mutateGenome(geneCrossover(a.genome, b.genome, this.rng), this.rng)
        );
        baby.energy = 2 * CONFIG.breedCost;
        baby.generation = Math.max(a.generation, b.generation) + 1;
        this.births.push(baby);
        this.birthCounter += 1;
        // console.log(`Fish ${baby.id} born, gen ${baby.generation}`);


    }

    private isReadyToBreed(f: Fish): boolean {
        return !f.dead
            && f.age >= CONFIG.adultAge
            && f.energy >= CONFIG.breedEnergy
            && f.breedCooldown <= 0;
    }

    private stats(dt: number) {
        this.worldCounter += dt;
        while (this.worldCounter >= CONFIG.reportInterval) {
            this.worldCounter -= CONFIG.reportInterval;
            let gen = 0
            for (const f of this.fish) {
                if (f.generation > gen) {
                    gen = f.generation;
                }
            }
            console.log(`Tick ${this.tick}: Gen: ${gen}, Fish: ${this.fish.length}, Births: ${this.birthCounter}, Deaths: ${this.starvedCounter + this.oldAgeCounter} (starved ${this.starvedCounter}, old age ${this.oldAgeCounter})`);
            this.birthCounter = 0;
            this.starvedCounter = 0;
            this.oldAgeCounter = 0;

        }

    }
}